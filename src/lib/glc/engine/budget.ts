import { amountIn, applyRates, limitHours, matches, ratesFor, shareAmount, splitHours, type Share } from './allocate.js';
import { minWageBase, type Legal, type OvertimeType } from './legal.js';
import { mulDiv, PPM, raise, rate, split } from './money.js';
import { addMonths, dateToYm, monthDiff, monthOf, monthRange, paidDays, yearOf, type YM } from './month.js';
import {
	addTotals,
	calcMonth,
	emptyTotals,
	grossUp,
	startingTaxBase,
	type IncentiveKind,
	type Incentives,
	type MonthContext,
	type MonthResult,
	type Totals
} from './payroll.js';
import { encodeRule, entryRule } from './rule.js';
import type { BudgetInput, EngineEntry, EnginePaymentType, EnginePerson, ItemKey, Line, PersonMonth, PersonResult, Warning } from './types.js';

interface Piece {
	type: EnginePaymentType;
	/** Zamlı ve güne göre azaltılmış; brüt ya da net */
	amount: number;
	net: boolean;
	rule: string;
	/** Kişisi belli olmayan ödemenin bu kişiye düşen payı */
	unassigned: boolean;
}

interface Active {
	index: number;
	days: number;
}

/** Bir ay içinde istisna sınırlarının kullanılan kısmı: aynı türden iki ödeme sınırı bir kez kullanır */
type Used = Record<string, number>;

const SHARE_RULE = encodeRule({ source: 'share', raises: [] });
const INCENTIVE_RULE = encodeRule({ source: 'incentive', raises: [] });
const INFLATION_RULE = encodeRule({ source: 'inflation', raises: [] });
const FILLED_RULE = encodeRule({ source: 'filled', raises: [] });
const NO_LIMIT = Number.MAX_SAFE_INTEGER;

const push = <K, V>(map: Map<K, V[]>, key: K, value: V) => {
	const list = map.get(key);
	if (list) list.push(value);
	else map.set(key, [value]);
};

/**
 * Bütün bütçenin hesabı. Hazırlık (kapsam, dağıtım, saat) bir kez yapılır; kişiler `person(i)` ile tek tek hesaplanır, böylece
 * çağıran araya girip ilerlemeyi yazabilir. Bütün kişiler bittikten sonra `unassigned()` kişisi belli olmayanları verir.
 */
export function prepareBudget(input: BudgetInput) {
	const { persons, firstMonth, lastMonth, raises, workdays } = input;
	const months = monthRange(firstMonth, lastMonth);
	const types = new Map(input.types.map((t) => [t.id, t]));
	const legalOf = new Map<YM, Legal>(months.map((m) => [m, input.legal(m)]));
	// Yıl içinde asgari ücret değişebilir: her ayın istisnası, önceki ayların kendi tutarları üzerinden birikir
	const previousMinWageBase = new Map(
		months.map((m) => [m, monthRange(yearOf(m) * 100 + 1, m).reduce((sum, x) => (x < m ? sum + minWageBase(input.legal(x)) : sum), 0)])
	);
	const warnings: Warning[] = [];
	const position = new Map(persons.map((p, i) => [p.id, i]));

	const peopleOf = (e: EngineEntry): number[] => {
		if (e.scope.personId != null) {
			const i = position.get(e.scope.personId);
			return i === undefined ? [] : [i];
		}
		const type = types.get(e.paymentTypeId)!;
		const out: number[] = [];
		persons.forEach((p, i) => {
			if (matches(p, e, type, input.noBulkOvertime)) out.push(i);
		});
		return out;
	};

	// Yinelenen ödemeler: kişi ve tür başına o ay geçerli tek giriş vardır
	const recurring: Map<number, EngineEntry[]>[] = persons.map(() => new Map());
	const others: EngineEntry[] = [];
	for (const e of input.entries) {
		if (!types.has(e.paymentTypeId)) continue;
		if (e.kind === 'recurring') for (const i of peopleOf(e)) push(recurring[i], e.paymentTypeId, e);
		else others.push(e);
	}
	// Elle girilen icmalin yerine geçer; sonra başlangıcı yeni olan, kişiye özel olan, en son girilen
	const rank = (a: EngineEntry, b: EngineEntry) =>
		Number(a.fromPayroll) - Number(b.fromPayroll) || b.startMonth! - a.startMonth! || Number(b.scope.personId != null) - Number(a.scope.personId != null) || b.id - a.id;
	for (const map of recurring) for (const list of map.values()) list.sort(rank);
	const winner = (i: number, typeId: number, m: YM) => recurring[i].get(typeId)?.find((e) => e.startMonth! <= m);

	const wageTypes = input.types.filter((t) => t.kind === 'wage').map((t) => t.id);
	const overtimeTypes = input.types.filter((t) => t.kind === 'overtime').map((t) => t.id);

	// Aylık kişi listesi: ayda en az bir gün çalışan ve ücreti olan kişiler
	const days: number[][] = persons.map((p) => months.map((m) => p.days ?? paidDays(m, p.hireDate, p.exitDate, p.away)));
	const noWage: (YM | null)[] = persons.map(() => null);
	const active: Active[][] = months.map((m, k) => {
		const list: Active[] = [];
		persons.forEach((_, i) => {
			if (days[i][k] === 0) return;
			if (!wageTypes.some((t) => (winner(i, t, m)?.amount ?? 0) > 0)) {
				noWage[i] ??= m;
				days[i][k] = 0;
				return;
			}
			list.push({ index: i, days: days[i][k] });
		});
		return list;
	});

	// Dağıtımla girilen yinelenen ödemenin o ay düşen payı: giriş → kişi → tutar
	const shares: Map<number, Map<number, Share>>[] = months.map((m, k) => {
		const groups = new Map<EngineEntry, number[]>();
		for (const { index } of active[k])
			for (const typeId of recurring[index].keys()) {
				const e = winner(index, typeId, m);
				if (e?.method === 'distribute') push(groups, e, index);
			}
		return new Map([...groups].map(([e, list]) => [e.id, new Map(list.map((i, at) => [i, { total: e.amount, count: list.length, at }]))]));
	});

	if (input.entries.some((e) => e.daily)) for (const m of months) if (!workdays[m]) warnings.push({ code: 'no_workdays', month: m });

	// Ek ödemeler, kişisi belli olmayanlar ve fazla mesai saatleri
	const extra: Map<number, { entry: EngineEntry; amount: number; share?: Share }[]>[] = months.map(() => new Map());
	const hours = new Map<number, Partial<Record<OvertimeType, number[]>>>();
	const addHours = (i: number, type: OvertimeType, k: number, value: number) => {
		let byType = hours.get(i);
		if (!byType) hours.set(i, (byType = {}));
		(byType[type] ??= months.map(() => 0))[k] += value;
	};
	const jobWeight = new Map(input.weights.filter((w) => w.jobId !== null).map((w) => [w.jobId!, w.value]));
	const personWeight = new Map(input.weights.filter((w) => w.personId !== null).map((w) => [w.personId!, w.value]));

	for (const e of others) {
		const people = peopleOf(e);
		months.forEach((m, k) => {
			const amount = amountIn(e, m);
			if (amount === 0) return;
			// Bütün liste değil, girişin kendi kişileri taranır: binlerce kişisel girişte süre kişi sayısının karesiyle artmasın
			const list: Active[] = people.filter((i) => days[i][k] > 0).map((i) => ({ index: i, days: days[i][k] }));
			if (list.length === 0) {
				warnings.push({ code: 'no_match', entryId: e.id, month: m, value: amount });
				return;
			}
			if (e.kind === 'overtime') {
				if (!e.overtimeType) return;
				if (e.hoursTotal) {
					const weight = (i: number) => (e.weighted ? (personWeight.get(persons[i].id) ?? jobWeight.get(persons[i].jobId) ?? PPM) : PPM);
					const parts = splitHours(
						amount,
						list.map((a) => ({ weight: weight(a.index), days: a.days }))
					);
					list.forEach((a, n) => addHours(a.index, e.overtimeType!, k, parts[n]));
				} else {
					// Genel tatilde kısa çalışma da tam gün sayılır
					const value = e.overtimeType === 'holiday' ? Math.max(amount, legalOf.get(m)!.holidayMinHours) : amount;
					for (const a of list) addHours(a.index, e.overtimeType, k, value);
				}
				return;
			}
			const total = e.kind === 'unassigned' ? amount * e.people : e.method === 'distribute' ? amount : null;
			list.forEach((a, at) => push(extra[k], a.index, { entry: e, amount, share: total === null ? undefined : { total, count: list.length, at } }));
		});
	}

	// Yıllık hafta içi sınırı: yalnızca 12 ayı da hesaplanan takvim yılında aranır
	const fullYears = [...new Set(months.map(yearOf))].filter((y) => months.filter((m) => yearOf(m) === y).length === 12);
	const overLimit = new Map<number, Warning[]>();
	for (const [i, byType] of hours) {
		const list = byType.weekday;
		if (!list) continue;
		for (const y of fullYears) {
			const at = months.findIndex((m) => yearOf(m) === y);
			const limit = legalOf.get(months[at])!.yearlyOvertimeHours;
			const part = list.slice(at, at + 12);
			const total = part.reduce((a, b) => a + b, 0);
			if (total <= limit) continue;
			push(overLimit, i, { code: 'yearly_overtime', personId: persons[i].id, month: months[at], value: total });
			if (input.limitYearlyOvertime) list.splice(at, 12, ...limitHours(part, limit));
		}
	}

	const companyIncentives = new Map<string, typeof input.incentives>();
	for (const x of input.incentives) push(companyIncentives, x.companyId, x);

	/** Teşvikin o aydaki değeri ve bitiş ayı */
	const incentivesIn = (p: EnginePerson, m: YM, taxed: boolean) => {
		const inc: Incentives = {};
		const ends: Partial<Record<IncentiveKind, YM>> = {};
		for (const x of companyIncentives.get(p.companyId) ?? []) {
			if (dateToYm(x.from) > m || (x.to && dateToYm(x.to) < m)) continue;
			const own = p.incentives.find((r) => r.kind === x.kind);
			// Hazine teşviki işyerinindir; işsizlik payı olmayan çalışanda (emekli, stajyer) uygulanmaz
			if (x.kind === 'treasury') {
				if (!taxed) continue;
				inc.treasury = x.value;
			} else {
				if (!own || (own.until && dateToYm(own.until) < m)) continue;
				if (x.kind === 'disabled') inc.disabled = x.value;
				else if (x.kind === 'employment') inc.employment = x.value;
				else if (x.kind === 'min_wage') inc.minWageDaily = x.value;
				else {
					inc.rdTime = own.rdTime;
					if (x.kind === 'rd_sgk') inc.rdSgk = x.value;
					else if (x.kind === 'rd_stamp') inc.rdStamp = x.value;
					else inc.rdTax = own.education || x.value;
				}
			}
			const until = [x.to, own?.until].filter((d) => d != null).map(dateToYm);
			// Aynı ayda iki satır varsa sonrakinin değeri kullanılır, bitişi de onunkidir
			ends[x.kind] = until.length ? Math.min(...until) : undefined;
		}
		return { inc, ends };
	};

	interface State {
		taxBase: number;
		carry1: number;
		carry2: number;
		/** Yıl içinde kullanılan sigorta primi indirimi */
		premium: number;
	}

	/** Bir kişinin bir ayı. `full` sonraki yıl için eksik ayı tamamlar: 30 gün, yalnızca yinelenen ödemeler. */
	function personMonth(i: number, k: number, state: State, full: boolean) {
		const p = persons[i];
		const m = months[k];
		const legal = legalOf.get(m)!;
		const rates = legal.sgk[p.workTypeId] ?? legal.general;
		const d = full ? 30 : days[i][k];
		const sgkDays = Math.max(1, rate(d, p.partRatio));
		const c: MonthContext = {
			month: m,
			legal,
			rates,
			sgkDays,
			previousTaxBase: startingTaxBase(m, state.taxBase),
			previousMinWageBase: previousMinWageBase.get(m),
			carry1: full ? 0 : state.carry1,
			carry2: full ? 0 : state.carry2,
			taxDeduction: p.taxDeduction
		};
		const premiumBefore = monthOf(m) === 1 ? 0 : state.premium;

		const pieces: Piece[] = [];
		let wageMonthly = 0;
		for (const [typeId, list] of recurring[i]) {
			const e = list.find((x) => x.startMonth! <= m);
			if (!e) continue;
			const type = types.get(typeId)!;
			const r = ratesFor(raises, p.jobId, 'recurring', m, e.raiseAfter);
			const share = e.method === 'distribute' ? (shares[k].get(e.id)?.get(i) ?? { total: 0, count: 1, at: 0 }) : undefined;
			let amount = share ? shareAmount(share, r) : applyRates(e.amount, r);
			if (e.daily) amount *= workdays[m] ?? 0;
			if (type.kind === 'wage') wageMonthly = amount;
			// Dağıtımda toplam değişmez, bu yüzden gün oranı uygulanmaz
			if (type.prorated && !share) amount = mulDiv(amount, d, 30);
			if (amount > 0) pieces.push({ type, amount, net: e.net, rule: entryRule(e, r), unassigned: false });
		}
		if (!full)
			for (const { entry: e, amount: raw, share } of extra[k].get(i) ?? []) {
				const type = types.get(e.paymentTypeId)!;
				const r = ratesFor(raises, p.jobId, 'extra', m, e.raiseAfter);
				let amount = share ? shareAmount(share, r) : applyRates(raw, r);
				if (type.prorated && !share) amount = mulDiv(amount, d, 30);
				if (amount > 0) pieces.push({ type, amount, net: e.net, rule: entryRule(e, r), unassigned: e.kind === 'unassigned' });
			}

		let totals = emptyTotals();
		const used: Used = {};
		let wage = 0;
		const mealDays = mulDiv((workdays[m] ?? 0) * 100, d, 30);
		const sgkLimit = (t: EnginePaymentType): [string, number] => {
			if (t.kind === 'meal') return ['sgk.meal', mulDiv(legal.mealSgkDaily, mealDays, 100)];
			if (t.kind === 'health' || t.kind === 'pension') return ['sgk.health', rate(legal.minWage, legal.healthSgkRate)];
			if (t.kind === 'child') return ['sgk.child', rate(legal.minWage, legal.childSgkRate)];
			return ['', 0];
		};
		const taxLimit = (piece: Piece): [string, number] => {
			switch (piece.type.kind) {
				case 'meal':
					return ['tax.meal', mulDiv(legal.mealTaxDaily, mealDays, 100)];
				case 'health':
				case 'life':
					return ['tax.premium', Math.max(0, Math.min(rate(wage, legal.premiumTaxRate), legal.minWage * 12 - premiumBefore))];
				case 'nursery':
					return ['tax.nursery', rate(legal.minWage, legal.nurseryTaxRate)];
				case 'child':
					return ['tax.child', legal.childTaxAmount];
				case 'family':
					return ['tax.family', wage * 2];
				case 'severance': {
					// Kişisi belli olmayanda hizmet süresi bilinmez, tutar tavanın altında sayılır
					if (piece.unassigned) return ['', NO_LIMIT];
					const end = p.exitDate ?? `${yearOf(m)}-${String(monthOf(m)).padStart(2, '0')}-28`;
					const served = Math.max(0, Math.round((Date.parse(end) - Date.parse(p.hireDate)) / 86_400_000) + 1);
					return ['tax.severance', mulDiv(legal.severanceCeiling, served, 365)];
				}
				default:
					return ['', 0];
			}
		};
		const taxable = (treatment: EnginePaymentType['sgk'], g: number, limit: () => [string, number]): number => {
			if (treatment === 'taxed') return g;
			if (treatment === 'exempt') return 0;
			const [key, value] = limit();
			return Math.max(0, g - Math.max(0, value - (used[key] ?? 0)));
		};
		const partsOf = (piece: Piece, g: number): Totals => {
			const sgk = taxable(piece.type.sgk, g, () => sgkLimit(piece.type));
			return {
				gross: g,
				sgk,
				tax: taxable(piece.type.tax, g, () => taxLimit(piece)),
				stamp: taxable(piece.type.stamp, g, () => (piece.type.kind === 'meal' ? ['stamp.meal', mulDiv(legal.mealTaxDaily, mealDays, 100)] : ['', 0])),
				carryable: piece.type.carries ? sgk : 0
			};
		};
		const paid: { piece: Piece; gross: number }[] = [];
		const add = (piece: Piece) => {
			const g = piece.net ? grossUp(piece.amount, totals, c, (x) => partsOf(piece, x)) : piece.amount;
			const parts = partsOf(piece, g);
			totals = addTotals(totals, parts);
			for (const [treatment, exempt, limit] of [
				[piece.type.sgk, g - parts.sgk, () => sgkLimit(piece.type)[0]],
				[piece.type.tax, g - parts.tax, () => taxLimit(piece)[0]],
				[piece.type.stamp, g - parts.stamp, () => (piece.type.kind === 'meal' ? 'stamp.meal' : '')]
			] as const) {
				if ((treatment === 'limit' || treatment === 'deduct') && exempt > 0) {
					const key = limit();
					used[key] = (used[key] ?? 0) + exempt;
				}
			}
			paid.push({ piece, gross: g });
			return g;
		};

		// Sıra: temel ücret, brüt ödemeler, fazla mesai (brüt ücretten bulunur), en son net ödemeler
		for (const x of pieces) if (x.type.kind === 'wage') wage += add(x);
		for (const x of pieces) if (x.type.kind !== 'wage' && !x.net) add(x);
		const byType = full ? undefined : hours.get(i);
		if (byType && overtimeTypes.length) {
			const isNet = pieces.some((x) => x.type.kind === 'wage' && x.net);
			const monthly = isNet ? mulDiv(wage, 30, d) : wageMonthly;
			let amount = 0;
			for (const [t, list] of Object.entries(byType) as [OvertimeType, number[]][])
				if (list[k] > 0) amount += mulDiv(monthly * list[k], legal.overtime[t], rate(legal.monthlyHours, p.partRatio) * PPM);
			if (amount > 0)
				add({
					type: types.get(overtimeTypes[0])!,
					amount,
					net: false,
					rule: encodeRule({ source: 'overtime', raises: [] }),
					unassigned: false
				});
		}
		for (const x of pieces) if (x.type.kind !== 'wage' && x.net) add(x);

		const { inc, ends } = incentivesIn(p, m, rates.employerUnemployment > 0);
		const result = calcMonth(totals, c, inc);
		if (result.sgkBase > result.ceiling) throw new Error(`SGK matrahı tavanı aştı: kişi ${p.id}, ay ${m}`);
		return { result, paid, ends, wage, d, premium: premiumBefore + (used['tax.premium'] ?? 0) };
	}

	type Draft = { item: ItemKey; amount: number; rule: string; until?: YM; unassigned?: boolean };

	function draftsOf(r: ReturnType<typeof personMonth>): Draft[] {
		const out: Draft[] = r.paid.map(({ piece, gross }) => ({
			item: `p:${piece.type.id}`,
			amount: gross,
			rule: piece.rule,
			unassigned: piece.unassigned
		}));
		out.push({ item: 'sgk', amount: r.result.employerSgk, rule: SHARE_RULE });
		out.push({ item: 'unemployment', amount: r.result.employerUnemployment, rule: SHARE_RULE });
		for (const [kind, amount] of Object.entries(r.result.incentives) as [IncentiveKind, number][])
			out.push({ item: `i:${kind}`, amount: -amount, rule: INCENTIVE_RULE, until: r.ends[kind] });
		return out;
	}

	interface Resolved extends Line {
		budgetCodeId: number | null;
		until?: YM;
	}

	const resolveCache = new Map<string, ReturnType<BudgetInput['resolve']>>();
	const resolve = (item: ItemKey, cc: number, classId: number) => {
		const key = `${item}/${cc}/${classId}`;
		let r = resolveCache.get(key);
		if (!r) resolveCache.set(key, (r = input.resolve(item, cc, classId)));
		return r;
	};

	/** Tutarı kişinin maliyet merkezlerine böler, aynı satırları toplar */
	function toLines(p: EnginePerson, m: YM, drafts: Draft[]): Resolved[] {
		const map = new Map<string, Resolved>();
		for (const x of drafts) {
			if (x.amount === 0) continue;
			const sign = x.amount < 0 ? -1 : 1;
			const parts = split(
				Math.abs(x.amount),
				p.splits.map((s) => s.rate)
			);
			p.splits.forEach((s, n) => {
				if (parts[n] === 0) return;
				const { id, budgetCodeId } = resolve(x.item, s.costCenterId, p.classId);
				const key = `${s.costCenterId}/${id}/${x.rule}/${x.until ?? ''}`;
				const old = map.get(key);
				if (old) old.amount += sign * parts[n];
				else
					map.set(key, {
						month: m,
						costCenterId: s.costCenterId,
						item: id,
						amount: sign * parts[n],
						rule: x.rule,
						budgetCodeId,
						until: x.until
					});
			});
		}
		return [...map.values()];
	}

	/** Bütçe yılının satırlarını sonraki yıllara taşır: önceki yılın aynı ayı × (1 + bütçe kodunun oranı) */
	function project(lines: Resolved[]): Line[] {
		const out = new Map<string, Line>();
		const budgetYear = yearOf(lastMonth);
		for (const l of lines) {
			let amount = Math.abs(l.amount);
			const sign = l.amount < 0 ? -1 : 1;
			for (let n = 1; n <= input.followingYears; n++) {
				const month = addMonths(l.month, n * 12);
				// Süresi bütçe yılında biten teşvik taşınmaz; sonra biten, bitiş ayına kadar taşınır
				if (l.until !== undefined && (l.until <= lastMonth || month > l.until)) break;
				amount = raise(amount, input.inflation(l.budgetCodeId, budgetYear + n) ?? 0);
				const key = `${month}/${l.costCenterId}/${l.item}`;
				const old = out.get(key);
				if (old) old.amount += sign * amount;
				else out.set(key, { month, costCenterId: l.costCenterId, item: l.item, amount: sign * amount, rule: INFLATION_RULE });
			}
		}
		return [...out.values()];
	}

	const budgetYearStart = addMonths(lastMonth, -11);
	const loose = new Map<string, Resolved>();

	function person(i: number): PersonResult {
		const p = persons[i];
		const out: PersonResult = { personId: p.id, taxBase: 0, months: [], lines: [], warnings: [...(overLimit.get(i) ?? [])] };
		const state: State = { taxBase: p.taxBase, carry1: p.carry1, carry2: p.carry2, premium: 0 };
		const before: State[] = [];
		const base: Resolved[] = [];
		const byMonth: Resolved[][] = months.map(() => []);
		let belowMin = false;
		let ended = false;
		if (noWage[i] !== null) out.warnings.push({ code: 'no_wage', personId: p.id, month: noWage[i]! });

		months.forEach((m, k) => {
			before.push({ ...state });
			if (days[i][k] === 0) {
				if (monthOf(m) === 1) Object.assign(state, { taxBase: 0, premium: 0 });
				state.carry2 = state.carry1;
				state.carry1 = 0;
				return;
			}
			const legal = legalOf.get(m)!;
			if (!legal.sgk[p.workTypeId] && !out.warnings.some((w) => w.code === 'no_rates')) out.warnings.push({ code: 'no_rates', personId: p.id, month: m });
			const r = personMonth(i, k, state, false);
			if (!belowMin && (legal.sgk[p.workTypeId] ?? legal.general).employee > 0) {
				const floor = mulDiv(rate(legal.minWage, p.partRatio), r.d, 30);
				if (r.wage < floor) {
					belowMin = true;
					out.warnings.push({ code: 'below_min_wage', personId: p.id, month: m, value: r.wage });
				}
			}
			if (!ended)
				for (const x of p.incentives)
					if (x.until && dateToYm(x.until) < m) {
						ended = true;
						out.warnings.push({ code: 'incentive_ended', personId: p.id, month: dateToYm(x.until) });
						break;
					}
			const { result } = r;
			const month: PersonMonth = {
				month: m,
				days: r.d,
				sgkBase: result.sgkBase,
				carryNew: result.carryOut1,
				carryUsed: state.carry1 + state.carry2 - result.carryOut2 - result.carryDropped,
				cost: result.cost
			};
			out.months.push(month);
			Object.assign(state, {
				taxBase: result.cumulativeTaxBase,
				carry1: result.carryOut1,
				carry2: result.carryOut2,
				premium: r.premium
			});
			const drafts = draftsOf(r);
			byMonth[k] = toLines(
				p,
				m,
				drafts.filter((x) => !x.unassigned)
			);
			for (const l of byMonth[k]) out.lines.push(plain(l));
			for (const l of toLines(
				p,
				m,
				drafts.filter((x) => x.unassigned)
			)) {
				const key = `${m}/${l.costCenterId}/${l.item}/${l.rule}`;
				const old = loose.get(key);
				if (old) old.amount += l.amount;
				else loose.set(key, l);
			}
		});

		out.taxBase = state.taxBase;

		// Sonraki yıllar: son ayda çalışan ve bütçe yılında ayrılmayan kişiler
		const last = months.length - 1;
		const leaves = p.exitDate !== null && dateToYm(p.exitDate) <= lastMonth;
		if (input.followingYears > 0 && days[i][last] > 0 && !leaves) {
			const start = monthDiff(firstMonth, budgetYearStart);
			let filled = false;
			for (let k = Math.max(0, start); k <= last; k++) {
				if (days[i][k] === 30) {
					base.push(...byMonth[k]);
					continue;
				}
				// Boş ya da eksik ay, izleyen ilk tam ayın yinelenen ödemeleriyle doldurulur; ek ödemeler yerinde kalır
				filled = true;
				let f = k;
				while (f < last && days[i][f] !== 30) f++;
				const drafts = draftsOf(personMonth(i, f, before[f], true)).map((x) => ({ ...x, rule: FILLED_RULE }));
				base.push(...toLines(p, months[k], drafts));
				const recurringItems = new Set([...recurring[i].keys()].map((t) => `p:${t}`));
				const extras = byMonth[k].filter((l) => extraItems(p, l, recurringItems));
				base.push(...extras);
			}
			// Bütçe yılı hesaplanan aylardan uzunsa (ilk ay yıl içinde) eksik aylar da doldurulur
			for (let n = start; n < 0; n++) {
				filled = true;
				let f = 0;
				while (f < last && days[i][f] !== 30) f++;
				const drafts = draftsOf(personMonth(i, f, before[f], true)).map((x) => ({ ...x, rule: FILLED_RULE }));
				base.push(...toLines(p, addMonths(firstMonth, n), drafts));
			}
			if (filled) out.warnings.push({ code: 'joiner_filled', personId: p.id });
			for (const l of project(base)) out.lines.push(l);
		}
		return out;
	}

	/** Satır, yinelenen olmayan bir ödeme türüne mi ait? */
	function extraItems(p: EnginePerson, l: Resolved, recurringItems: Set<string>): boolean {
		for (const t of input.types) if (!recurringItems.has(`p:${t.id}`) && resolve(`p:${t.id}`, l.costCenterId, p.classId).id === l.item) return true;
		return false;
	}

	/** Kişisi belli olmayan ödemeler: ay ve maliyet merkezi bazında; bütün kişiler hesaplandıktan sonra çağrılır */
	function unassigned(): Line[] {
		const lines = [...loose.values()];
		return [...lines.map(plain), ...project(lines.filter((l) => l.month >= budgetYearStart))];
	}

	/** Kişinin yalnızca ilk ayının bordrosu: icmal kontrolü */
	const payslip = (i: number): MonthResult | null => {
		const { taxBase, carry1, carry2 } = persons[i];
		return days[i][0] === 0 ? null : personMonth(i, 0, { taxBase, carry1, carry2, premium: 0 }, false).result;
	};

	return { months, payslip, winner, warnings, count: persons.length, person, unassigned, hoursOf: (i: number) => hours.get(i), activeIn: (k: number) => active[k] };
}

const plain = (l: Line): Line => ({
	month: l.month,
	costCenterId: l.costCenterId,
	item: l.item,
	amount: l.amount,
	rule: l.rule
});

export type { MonthResult };

import { equalPart, raise, splitEqual, split } from './money.js';
import { yearOf, type YM } from './month.js';
import type { EngineEntry, EnginePaymentType, EnginePerson, Raise, Scope } from './types.js';

export function inScope(p: EnginePerson, s: Scope): boolean {
	if (s.personId != null) return p.id === s.personId;
	return (
		(s.companyId == null || p.companyId === s.companyId) &&
		(s.organizationId == null || p.organizationId === s.organizationId) &&
		(s.costCenterId == null || p.splits.some((x) => x.costCenterId === s.costCenterId)) &&
		(s.classId == null || p.classId === s.classId) &&
		(s.jobId == null || p.jobId === s.jobId) &&
		(s.jobTypeId == null || p.jobTypeId === s.jobTypeId)
	);
}

/** Girişin kişileri. Adıyla girilen kişi hiçbir kuralla hariç kalmaz; kapalı görev tipi yalnızca toplu girişte geçerlidir. */
export function matches(
	p: EnginePerson,
	e: Pick<EngineEntry, 'scope' | 'excludeJobTypes' | 'excludeJobs' | 'excludePersons' | 'includePersons' | 'kind'>,
	type: Pick<EnginePaymentType, 'closedJobTypes'>,
	noBulkOvertime: number[] = []
): boolean {
	if (!inScope(p, e.scope)) return false;
	if (e.scope.personId != null) return true;
	if (e.excludePersons.includes(p.id)) return false;
	if (e.includePersons.includes(p.id)) return true;
	if (e.excludeJobTypes.includes(p.jobTypeId) || e.excludeJobs.includes(p.jobId)) return false;
	if (type.closedJobTypes.includes(p.jobTypeId)) return false;
	return !(e.kind === 'overtime' && noBulkOvertime.includes(p.workTypeId));
}

/** O ay geçerli zam oranları, dönem sırasıyla. Görev oranı o dönemde genel oranın yerine geçer. */
export function ratesFor(raises: Raise[], jobId: number, group: 'recurring' | 'extra', m: YM, after: YM | null): [YM, number][] {
	const byMonth = new Map<YM, number>();
	for (const r of raises) if (r.jobId === null && r[group] !== null) byMonth.set(r.month, r[group]);
	for (const r of raises) if (r.jobId === jobId && r[group] !== null) byMonth.set(r.month, r[group]);
	return [...byMonth].filter(([p, v]) => v !== 0 && p <= m && (after === null || p > after)).sort((a, b) => a[0] - b[0]);
}

export const applyRates = (amount: number, rates: [YM, number][]) => rates.reduce((a, [, r]) => raise(a, r), amount);

/** Dağıtımda bir kişinin payı: toplam, kaç kişiye bölündüğü ve kişinin sırası */
export interface Share {
	total: number;
	count: number;
	at: number;
}
/** Zam toplam tutara eklenir, sonra bölünür: önce bölünürse kuruş yuvarlamaları toplamı kaydırır */
export const shareAmount = (s: Share, rates: [YM, number][]) => equalPart(applyRates(s.total, rates), s.count, s.at);

/** Girişin o aydaki toplam ya da kişi başı tutarı, zamsız */
export function amountIn(e: EngineEntry, m: YM): number {
	if (e.kind === 'recurring') return e.startMonth !== null && m >= e.startMonth ? e.amount : 0;
	let a = e.months[m] ?? 0;
	if (e.annual && e.annual.year === yearOf(m)) a += splitEqual(e.annual.amount, 12)[(m % 100) - 1];
	return a;
}

/** Yıllık saat sınırını aşan kısım 12'ye bölünüp her aydan düşülür; yetmeyen ayın kalanı öteki aylardan eşit düşülür. */
export function limitHours(hours: number[], limit: number): number[] {
	let excess = hours.reduce((a, b) => a + b, 0) - limit;
	const out = [...hours];
	while (excess > 0) {
		const open = out.map((h, i) => (h > 0 ? i : -1)).filter((i) => i >= 0);
		const cuts = splitEqual(excess, open.length);
		excess = 0;
		open.forEach((i, k) => {
			const cut = Math.min(out[i], cuts[k]);
			out[i] -= cut;
			excess += cuts[k] - cut;
		});
	}
	return out;
}

/** Toplam saati katsayı × gün ÷ 30 ağırlığıyla böler */
export const splitHours = (total: number, people: { weight: number; days: number }[]) =>
	split(
		total,
		people.map((p) => p.weight * p.days)
	);

import { describe, expect, it } from 'vitest';
import { limitHours } from './allocate.js';
import { prepareBudget } from './budget.js';
import { entry, extra, inputOf, itemId, person, run, T, total, TYPES, wage } from './fixtures/build.js';
import { INTERN, LEGAL_2026, RETIRED } from './fixtures/legal-2026.js';
import { split, splitEqual } from './money.js';
import { monthRange, paidDays } from './month.js';
import { deduct, emptyTotals } from './payroll.js';
import type { EngineEntry } from './types.js';

const cost = (r: ReturnType<typeof run>, i: number, month: number) => r.people[i].months.find((m) => m.month === month)!.cost / 100;
const base = (r: ReturnType<typeof run>, i: number) => r.people[i].months.map((m) => m.sgkBase / 100);
/** Aynı ücretle ödemesiz hesaba göre ek maliyet */
const added = (tl: number, entries: EngineEntry[], month: number, workdays: Record<number, number> = {}) => {
	const persons = [person(1)];
	const a = run({ persons, entries: [wage(1, tl), ...entries], workdays });
	return cost(a, 0, month) - cost(run({ persons, entries: [wage(1, tl)] }), 0, month);
};
const hours = (o: Partial<EngineEntry>) => entry({ kind: 'overtime', paymentTypeId: T.overtime, startMonth: null, ...o });

describe('onaylı senaryolar, kişinin yılı', () => {
	it('1. asgari ücretlinin yıllık maliyeti', () => {
		const r = run({ persons: [person(1)], entries: [wage(1, 33_030)] });
		expect(total(r.lines)).toBe(482_568.36);
		expect(cost(r, 0, 202607)).toBe(40_214.03);
	});
	it('3 ve 4. brüt 100.000 ve 400.000', () => {
		const r = run({ persons: [person(1), person(2)], entries: [wage(1, 100_000), wage(2, 400_000)] });
		expect(total(r.people[0].lines)).toBe(1_461_000);
		expect(total(r.people[1].lines)).toBe(5_575_874.76);
		expect(total(r.people[1].lines, { month: 202605, item: itemId('sgk') })).toBe(64_656.23);
		expect(total(r.people[1].lines, { month: 202605, item: itemId('i:treasury') })).toBe(-5_945.4);
	});
	it('5. net 80.000 her ay yeniden brütleşir', () => {
		const r = run({ persons: [person(1)], entries: [wage(1, 80_000, { net: true })] });
		const gross = (month: number) => total(r.lines, { month, item: T.wage });
		expect([gross(202601), gross(202606), gross(202612)]).toEqual([105_660.81, 123_244.8, 120_954.45]);
		expect(total(r.lines)).toBe(1_711_524.63);
	});
	it('6. tavanı aşan prim Nisan’a devreder', () => {
		const r = run({ persons: [person(1)], entries: [wage(1, 200_000), extra(T.bonus, { 202603: 150_000 })] });
		expect(base(r, 0).slice(2, 5)).toEqual([297_270, 252_730, 200_000]);
		expect(r.people[0].months[2].carryNew / 100).toBe(52_730);
		expect(r.people[0].months[3].carryUsed / 100).toBe(52_730);
	});
	it('7. Aralık priminin devri yıl sonunda sıfırlanmaz', () => {
		const r = run({
			persons: [person(1)],
			firstMonth: 202612,
			lastMonth: 202702,
			entries: [wage(1, 200_000), extra(T.bonus, { 202612: 150_000 })]
		});
		expect(base(r, 0)).toEqual([297_270, 252_730, 200_000]);
	});
	it('8. Kasım primi iki aya devreder', () => {
		const r = run({
			persons: [person(1)],
			firstMonth: 202611,
			lastMonth: 202702,
			entries: [wage(1, 270_000), extra(T.bonus, { 202611: 70_000 })]
		});
		expect(base(r, 0)).toEqual([297_270, 297_270, 285_460, 270_000]);
	});
	it('9. iki ayda kullanılamayan devir silinir', () => {
		const r = run({
			persons: [person(1)],
			firstMonth: 202603,
			lastMonth: 202606,
			entries: [wage(1, 250_000), extra(T.bonus, { 202603: 400_000 })]
		});
		expect(base(r, 0)).toEqual([297_270, 297_270, 297_270, 250_000]);
		const m = r.people[0].months;
		expect((m[0].carryNew - m[1].carryUsed - m[2].carryUsed) / 100).toBe(258_190);
	});
	it('10. ücretin tavanı aşan kısmı devretmez', () => {
		const r = run({ persons: [person(1)], entries: [wage(1, 320_000), wage(1, 200_000, { startMonth: 202602 })] });
		expect(base(r, 0).slice(0, 2)).toEqual([297_270, 200_000]);
	});
	it('11-13. emekli, stajyer, yarım gün', () => {
		const half = { partRatio: 500_000 };
		const r = run({
			persons: [person(1, { workTypeId: RETIRED }), person(2, { workTypeId: INTERN }), person(3, half), person(4, half)],
			entries: [wage(1, 60_000), wage(2, 16_515), wage(3, 180_000), wage(4, 60_000)]
		});
		expect([0, 1, 2, 3].map((i) => cost(r, i, 202601))).toEqual([74_850, 17_505.9, 212_328.11, 73_050]);
		expect(r.people[2].months[0].sgkBase / 100).toBe(148_635);
	});
	it('14. ay ortasında giriş ve çıkış', () => {
		const r = run({
			persons: [person(1, { hireDate: '2026-08-07' }), person(2, { exitDate: '2026-08-15' })],
			entries: [wage(1, 60_000), wage(2, 60_000)]
		});
		expect(r.people[0].months[0]).toMatchObject({ month: 202608, days: 25, cost: 6_087_500 });
		expect(cost(r, 1, 202608)).toBe(36_525);
		expect(r.people[1].months.at(-1)!.month).toBe(202608);
	});
	it('15. ücretsiz izinden dönüşte girilen ücrete önceki zam eklenmez', () => {
		const r = run({
			persons: [person(1, { away: [{ from: '2025-08-01', to: '2026-03-15' }] })],
			entries: [wage(1, 90_000, { fromPayroll: true }), wage(1, 117_000, { startMonth: 202603, raiseAfter: 202603 })],
			raises: [{ month: 202601, jobId: null, recurring: 300_000, extra: null }]
		});
		expect(r.people[0].months[0]).toMatchObject({ month: 202603, days: 16, cost: 7_597_200 });
		expect(cost(r, 0, 202604)).toBe(142_447.5);
	});
	it('16. yıl içinde iki zam birikir', () => {
		const r = run({
			persons: [person(1)],
			entries: [wage(1, 100_000)],
			raises: [
				{ month: 202607, jobId: null, recurring: 100_000, extra: null },
				{ month: 202601, jobId: null, recurring: 300_000, extra: null }
			]
		});
		expect(total(r.lines, { month: 202601, item: T.wage })).toBe(130_000);
		expect(total(r.lines, { month: 202607, item: T.wage })).toBe(143_000);
		expect(total(r.lines)).toBe(1_994_265);
	});
	it('17. görev oranı genel oranın yerine geçer', () => {
		const r = run({
			persons: [person(1, { jobId: 5 }), person(2)],
			entries: [wage(1, 50_000), wage(2, 50_000)],
			raises: [
				{ month: 202601, jobId: null, recurring: 300_000, extra: null },
				{ month: 202601, jobId: 5, recurring: 400_000, extra: null }
			]
		});
		expect(r.people.map((p) => total(p.lines, { month: 202601, item: T.wage }))).toEqual([70_000, 65_000]);
	});
	it('18. ek ödemeye ödeme ayına kadarki zam eklenir', () => {
		const r = run({
			persons: [person(1)],
			firstMonth: 202609,
			lastMonth: 202712,
			entries: [wage(1, 50_000), extra(T.misc, { 202609: 10_000, 202612: 10_000, 202703: 10_000 })],
			raises: [{ month: 202701, jobId: null, recurring: null, extra: 300_000 }]
		});
		expect([202609, 202612, 202703, 202704].map((month) => total(r.lines, { month, item: T.misc }))).toEqual([10_000, 10_000, 13_000, 0]);
	});
});

describe('onaylı senaryolar, fazla mesai', () => {
	const scope = { personId: 1 };
	const of = (o: Partial<EngineEntry>) =>
		total(run({ persons: [person(1)], entries: [wage(1, 90_000), hours({ scope, ...o })] }).lines, {
			month: 202601,
			item: T.overtime
		});
	it('19 ve 20. dört tür ve kısa genel tatil', () => {
		const m = (h: number) => ({ 202601: h * 100 });
		expect(of({ overtimeType: 'extra_hours', months: m(10) })).toBe(5_000);
		expect(of({ overtimeType: 'weekday', months: m(10) })).toBe(6_000);
		expect(of({ overtimeType: 'weekend', months: m(10) })).toBe(6_000);
		expect(of({ overtimeType: 'holiday', months: m(10) })).toBe(8_000);
		expect(of({ overtimeType: 'holiday', months: m(1) })).toBe(6_000);
		expect(of({ overtimeType: 'weekend', months: m(3) })).toBe(1_800);
	});
	it('21. hariç tutulanlar dışında eşit bölünür', () => {
		const persons = Array.from({ length: 20 }, (_, i) => person(i + 1, i < 2 ? { jobTypeId: 9 } : {}));
		const e = hours({ overtimeType: 'weekday', hoursTotal: true, months: { 202601: 20_000 }, excludePersons: [3, 4] });
		const { budget } = run({ persons, entries: [...persons.map((p) => wage(p.id, 50_000)), e] });
		const list = persons.map((_, i) => budget.hoursOf(i)?.weekday?.[0]);
		expect(list.slice(0, 4)).toEqual([undefined, undefined, undefined, undefined]);
		expect(list.slice(4)).toEqual(Array(16).fill(1_250));
	});
	it('22. ağırlıklı bölme ve eksik gün', () => {
		const persons = [person(1), person(2), person(3, { hireDate: '2026-01-17' })];
		const e = hours({ overtimeType: 'weekday', hoursTotal: true, weighted: true, months: { 202601: 10_000 } });
		const { budget } = run({
			persons,
			entries: [...persons.map((p) => wage(p.id, 50_000)), e],
			weights: [{ jobId: null, personId: 1, value: 1_500_000 }]
		});
		expect(persons.map((_, i) => budget.hoursOf(i)!.weekday![0])).toEqual([5_000, 3_333, 1_667]);
	});
	it('23. yıllık 270 saat', () => {
		const year = (a: number, b: number) => [...Array(6).fill(a), ...Array(6).fill(b)];
		expect(limitHours(year(2_750, 2_750), 27_000)).toEqual(Array(12).fill(2_250));
		expect(limitHours(year(5_000, 200), 27_000)).toEqual(year(4_500, 0));
	});
	it('270 saat yalnızca tam takvim yılında aranır ve teklif kabul edilirse uygulanır', () => {
		const e = hours({
			scope: { personId: 1 },
			overtimeType: 'weekday',
			months: Object.fromEntries(monthRange(202609, 202712).map((m) => [m, 5_000]))
		});
		const o = { persons: [person(1)], entries: [wage(1, 90_000), e], firstMonth: 202609, lastMonth: 202712 };
		const free = run(o);
		expect(free.warnings).toMatchObject([{ code: 'yearly_overtime', month: 202701, value: 60_000 }]);
		const cut = run({ ...o, limitYearlyOvertime: true }).budget.hoursOf(0)!.weekday!;
		expect(cut.slice(0, 4)).toEqual(Array(4).fill(5_000));
		expect(cut.slice(4).reduce((a, b) => a + b, 0)).toBe(27_000);
	});
});

describe('onaylı senaryolar, dağıtım ve net ödemeler', () => {
	it('24. dağıtım ve birim maliyet', () => {
		expect(splitEqual(10_000_000, 3)).toEqual([3_333_333, 3_333_333, 3_333_334]);
		const persons = Array.from({ length: 50 }, (_, i) => person(i + 1));
		const wages = persons.map((p) => wage(p.id, 50_000));
		const share = run({ persons, entries: [...wages, extra(T.misc, { 202601: 100_000 }, { method: 'distribute' })] });
		const unit = run({ persons, entries: [...wages, extra(T.misc, { 202601: 2_000 }, { method: 'unit' })] });
		for (const r of [share, unit]) {
			expect(total(r.people[0].lines, { item: T.misc })).toBe(2_000);
			expect(total(r.lines, { item: T.misc })).toBe(100_000);
		}
	});
	it('dağıtılan tutara zam bölmeden önce eklenir: toplam kuruşu kuruşuna kalır', () => {
		const persons = Array.from({ length: 7 }, (_, i) => person(i + 1));
		const raises = [
			{ month: 202601, jobId: null, recurring: 250_000, extra: 250_000 },
			{ month: 202607, jobId: null, recurring: 100_000, extra: 100_000 }
		];
		const entries = [
			...persons.map((p) => wage(p.id, 50_000)),
			extra(T.misc, { 202609: 100_000 }, { method: 'distribute' }),
			extra(T.leave, { 202609: 100_000 }, { kind: 'unassigned', people: 2 })
		];
		const r = run({ persons, entries, raises });
		expect(total(r.lines, { item: T.misc, month: 202609 })).toBe(137_500);
		expect(total(r.lines, { item: T.leave, month: 202609 })).toBe(275_000);
	});
	it('25. net prim', () => {
		const net = (m: number) => [extra(T.misc, { [m]: 10_000 }, { net: true })];
		expect(added(100_000, net(202601), 202601)).toBeCloseTo(17_030.12, 2);
		expect(added(100_000, net(202610), 202610)).toBeCloseTo(19_864.27, 2);
	});
	it('26 ve 27. günlük net yemek', () => {
		const days = Object.fromEntries(monthRange(202601, 202612).map((m) => [m, 22]));
		const meal = entry({ paymentTypeId: T.meal, amount: 40_000, daily: true, net: true });
		expect([202601, 202603, 202605, 202612].map((m) => +added(100_000, [meal], m, days).toFixed(2))).toEqual([10_346.62, 10_583.43, 10_970.12, 10_970.12]);
		expect(added(400_000, [meal], 202601, days)).toBeCloseTo(9_376.34, 2);
		const r = run({
			persons: [person(1)],
			entries: [wage(1, 100_000), meal],
			workdays: days,
			legal: () => ({ ...LEGAL_2026, mealSgkDaily: 15_800 })
		});
		expect(total(r.lines, { month: 202601, item: T.meal })).toBe(10_234.45);
		expect(cost(r, 0, 202601)).toBe(133_454.41);
	});
	it('28. özel sağlık sigortası', () => {
		const of = (tl: number) => {
			const e = entry({ paymentTypeId: T.health, amount: tl * 100, net: true });
			const r = run({ persons: [person(1)], entries: [wage(1, 100_000), e] });
			return [total(r.lines, { month: 202601, item: T.health }), +(cost(r, 0, 202601) - 121_750).toFixed(2)];
		};
		expect(of(2_500)).toEqual([2_519.12, 2_519.12]);
		expect(of(12_000)).toEqual([12_413.56, 12_958.3]);
		expect(of(20_000)).toEqual([23_061.08, 25_921.66]);
	});
	it('29. kişisi belli olmayan ödeme kişilere bölünür, maliyet merkezinde görünür', () => {
		const r = run({
			persons: [person(1), person(2), person(3, { splits: [{ costCenterId: 2, rate: 1_000_000 }] })],
			entries: [wage(1, 100_000), wage(2, 290_000), wage(3, 400_000), extra(T.leave, { 202601: 30_000 }, { kind: 'unassigned', people: 2 })]
		});
		expect(r.people.map((p) => p.months[0].sgkBase / 100)).toEqual([120_000, 297_270, 297_270]);
		expect(r.loose.map((l) => [l.costCenterId, l.amount / 100])).toEqual([
			[1, 40_000],
			[2, 20_000]
		]);
		expect(total(r.people[0].lines, { item: T.leave })).toBe(0);
	});
	it('30. kıdem ve ihbar', () => {
		const r = run({
			persons: [person(1, { hireDate: '2017-11-01', exitDate: '2026-08-15' })],
			firstMonth: 202608,
			entries: [wage(1, 50_000), extra(T.severance, { 202608: 430_000 }), extra(T.notice, { 202608: 90_000 })]
		});
		expect(cost(r, 0, 202608)).toBe(550_437.5);
		expect(r.people[0].months[0].sgkBase / 100).toBe(25_000);
	});
});

describe('onaylı senaryolar, teşvik ve sonraki yıllar', () => {
	const inc = (kind: 'treasury' | 'disabled' | 'rd_sgk' | 'rd_tax' | 'rd_stamp', value: number, to: string | null = null) => ({
		companyId: 'c1',
		kind,
		value,
		from: '2026-01-01',
		to
	});
	it('31. Hazine teşviki kapalı, 2 ve 5 puan', () => {
		const of = (v: number) => cost(run({ persons: [person(1)], entries: [wage(1, 100_000)], incentives: v ? [inc('treasury', v)] : [] }), 0, 202601);
		expect([0, 20_000, 50_000].map(of)).toEqual([123_750, 121_750, 118_750]);
	});
	it('32. engelli teşviki yalnızca hakkı olan kişide', () => {
		const right = { incentives: [{ kind: 'disabled' as const, until: null, rdTime: 0, education: 0 }] };
		const r = run({
			persons: [person(1, right), person(2, right), person(3)],
			entries: [wage(1, 33_030), wage(2, 100_000), wage(3, 100_000)],
			incentives: [inc('treasury', 20_000), inc('disabled', 1_000_000)]
		});
		expect([0, 1, 2].map((i) => cost(r, i, 202601))).toEqual([33_690.6, 114_565.97, 121_750]);
	});
	it('33. Ar-Ge', () => {
		const right = (rdTime: number) => (['rd_sgk', 'rd_tax', 'rd_stamp'] as const).map((kind) => ({ kind, until: null, rdTime, education: 800_000 }));
		const r = run({
			persons: [person(1, { incentives: right(1_000_000) }), person(2, { incentives: right(800_000) })],
			entries: [wage(1, 150_000), wage(2, 150_000)],
			incentives: [inc('treasury', 20_000), inc('rd_sgk', 500_000), inc('rd_tax', 950_000), inc('rd_stamp', 1_000_000)]
		});
		expect([0, 1].map((i) => cost(r, i, 202601))).toEqual([154_993.76, 160_520.01]);
	});
	it('34. maliyet merkezlerine bölme', () => {
		expect(split(12_175_000, [600_000, 400_000])).toEqual([7_305_000, 4_870_000]);
		expect(split(4_021_403, [333_300, 333_300, 333_400])).toEqual([1_340_334, 1_340_334, 1_340_735]);
	});
	it('35. enflasyon önceki yılın aynı ayına uygulanır', () => {
		const r = run({
			persons: [person(1)],
			firstMonth: 202801,
			lastMonth: 202812,
			followingYears: 4,
			entries: [wage(1, 60_000), extra(T.bonus, { 202804: 100_000 })],
			inflation: (_, y) => ({ 2029: 200_000, 2030: 150_000 })[y] ?? 0
		});
		expect(total(r.lines, { month: 202904, item: T.bonus })).toBe(120_000);
		expect(total(r.lines, { month: 203004, item: T.bonus })).toBe(138_000);
		expect(total(r.lines, { month: 202903, item: T.bonus })).toBe(0);
		expect(total(r.lines, { year: 2032, item: T.wage })).toBe(60_000 * 1.2 * 1.15 * 12);
	});
	it('36. giren tamamlanır, ayrılan taşınmaz', () => {
		const r = run({
			persons: [person(1, { hireDate: '2028-03-16' }), person(2, { exitDate: '2028-10-31' })],
			firstMonth: 202801,
			lastMonth: 202812,
			followingYears: 4,
			entries: [wage(1, 60_000), wage(2, 60_000)],
			inflation: () => 200_000
		});
		expect(total(r.people[0].lines, { month: 202803, item: T.wage })).toBe(32_000);
		for (const m of monthRange(202901, 202912)) expect(total(r.people[0].lines, { month: m, item: T.wage })).toBe(72_000);
		expect(total(r.people[0].lines, { year: 2029, item: T.wage })).toBe(864_000);
		expect(total(r.people[1].lines, { year: 2029 })).toBe(0);
		expect(r.warnings).toMatchObject([{ code: 'joiner_filled', personId: 1 }]);
	});
	it('süresi bütçe yılında biten teşvik sonraki yıla taşınmaz', () => {
		const of = (to: string | null) =>
			total(
				run({
					persons: [person(1)],
					entries: [wage(1, 100_000)],
					followingYears: 2,
					incentives: [inc('treasury', 20_000, to)]
				}).lines,
				{ year: 2027, item: itemId('i:treasury') }
			);
		expect([of('2026-12-31'), of('2027-06-30'), of(null)]).toEqual([0, -12_000, -24_000]);
	});
});

describe('yıl içinde biriken tutarlar', () => {
	it('Ocak’ta çalışmayan kişinin sigorta primi indirimi de yeniden başlar', () => {
		const costs = (healthFrom: number) => {
			const r = run({
				persons: [person(1, { away: [{ from: '2027-01-01', to: '2027-01-31' }] })],
				firstMonth: 202609,
				lastMonth: 202712,
				entries: [
					wage(1, 300_000, { startMonth: 202609 }),
					entry({ paymentTypeId: T.health, scope: { personId: 1 }, amount: 4_000_000, net: true, startMonth: healthFrom })
				]
			});
			return r.people[0].months.filter((m) => m.month > 202701).map((m) => m.cost);
		};
		// 2026’da ödenen prim, 2027’nin sınırını azaltmaz
		expect(costs(202609)).toEqual(costs(202702));
	});
	describe('asgari ücret Temmuz’da artınca', () => {
		const legal = (m: number) => ({ ...LEGAL_2026, minWage: m < 202607 ? 3_303_000 : 4_000_000 });
		// Neti, brütün %15 işçi payı düşülmüş hâlidir: gelir ve damga vergisi yoktur
		const entries = [wage(1, 28_075.5, { net: true }), wage(1, 34_000, { net: true, startMonth: 202607 })];
		const gross = (r: ReturnType<typeof run>) => r.budget.months.map((month) => total(r.lines, { month, item: T.wage }));

		it('asgari ücretliden yine vergi kesilmez', () => {
			const r = run({ persons: [person(1)], legal, entries });
			expect(gross(r)).toEqual([...Array(6).fill(33_030), ...Array(6).fill(40_000)]);
		});
		it('istisna, önceki ayların kendi asgari ücretleri üzerinden birikir', () => {
			// Önceki altı ay 168.453; Temmuz 34.000: 21.547 × %15 + 12.453 × %20
			const r = run({ persons: [person(1, { taxBase: 100_000_000 })], firstMonth: 202607, legal, entries: [wage(1, 200_000)] });
			expect(r.budget.payslip(0)!.taxExemption).toBe(572_265);
		});
	});
	it('aynı ayda iki teşvik satırı varsa bitiş tarihi de kullanılan satırınkidir', () => {
		const row = { companyId: 'c1', kind: 'treasury' as const, value: 20_000, from: '2026-01-01' };
		const r = run({
			persons: [person(1)],
			followingYears: 1,
			incentives: [
				{ ...row, to: '2026-12-31' },
				{ ...row, to: null }
			],
			entries: [wage(1, 50_000)]
		});
		const treasury = (year: number) => total(r.lines, { year, item: itemId('i:treasury') });
		expect(treasury(2026)).toBeLessThan(0);
		expect(treasury(2027)).toBe(treasury(2026));
	});
});

describe('tutarlılık', () => {
	it('maliyet merkezi satırlarının toplamı kişinin maliyetine eşittir', () => {
		const thirds = [333_300, 333_300, 333_400].map((rate, i) => ({ costCenterId: i + 1, rate }));
		const r = run({
			persons: [person(1, { splits: thirds })],
			entries: [
				wage(1, 81_234.57, { net: true }),
				entry({ paymentTypeId: T.health, amount: 1_234_567, net: true }),
				extra(T.bonus, { 202603: 333_333.33, 202612: 777.77 }, { net: true })
			]
		});
		for (const m of r.people[0].months) expect(total(r.lines, { month: m.month })).toBeCloseTo(m.cost / 100, 2);
	});
	it('netten bulunan brüt aynı neti verir ve en küçüktür', () => {
		const c = {
			month: 202606,
			legal: LEGAL_2026,
			rates: LEGAL_2026.general,
			sgkDays: 30,
			previousTaxBase: 38_123_457,
			carry1: 0,
			carry2: 0
		};
		const netOf = (g: number) => deduct({ ...emptyTotals(), gross: g, sgk: g, tax: g, stamp: g }, c).net;
		for (let n = 4_000_000; n < 40_000_000; n += 1_234_567) {
			const r = run({
				persons: [person(1, { taxBase: c.previousTaxBase })],
				firstMonth: 202606,
				entries: [wage(1, n / 100, { net: true })]
			});
			const g = Math.round(total(r.lines, { month: 202606, item: T.wage }) * 100);
			expect(netOf(g)).toBe(n);
			for (let x = g - 60; x < g; x++) expect(netOf(x)).toBeLessThan(n);
		}
	});
	it('elle girilen yinelenen ödeme icmalden gelenin yerine başlangıç ayından itibaren geçer', () => {
		const r = run({
			persons: [person(1)],
			entries: [
				wage(1, 50_000),
				entry({ paymentTypeId: T.road, scope: { personId: 1 }, amount: 100_000, fromPayroll: true }),
				entry({ paymentTypeId: T.road, amount: 300_000, startMonth: 202604, method: 'unit' })
			]
		});
		expect([202603, 202604].map((month) => total(r.lines, { month, item: T.road }))).toEqual([1_000, 3_000]);
	});
	it('kapalı görev tipi toplu girişte hariçtir, adıyla dahil edilir', () => {
		const types = TYPES.map((t) => (t.id === T.bonus ? { ...t, closedJobTypes: [9] } : t));
		const persons = [person(1), person(2, { jobTypeId: 9 }), person(3, { jobTypeId: 9 })];
		const r = run({
			persons,
			types,
			entries: [...persons.map((p) => wage(p.id, 50_000)), extra(T.bonus, { 202601: 900 }, { method: 'unit', includePersons: [3] })]
		});
		expect(r.people.map((p) => total(p.lines, { item: T.bonus }))).toEqual([900, 0, 900]);
	});
	it('kişiye özel girişler çalışılmayan ayda yazılmaz; binlercesi hesabı yavaşlatmaz', () => {
		const persons = Array.from({ length: 5_000 }, (_, i) => person(i + 1, i === 1 ? { exitDate: '2026-01-31' } : {}));
		const wages = persons.map((p) => wage(p.id, 50_000));
		const year = monthRange(202601, 202612);
		const bonuses = persons.map((p) => extra(T.bonus, Object.fromEntries(year.map((m) => [m, p.id])), { scope: { personId: p.id } }));
		const start = performance.now();
		const budget = prepareBudget(inputOf({ persons, entries: [...wages, ...bonuses] }));
		// Eski yöntem (her girişte bütün liste) 2 saniyeyi aşıyordu
		expect(performance.now() - start).toBeLessThan(1_000);
		const bonusOf = (i: number, month: number) => total(budget.person(i).lines, { month, item: T.bonus });
		expect([bonusOf(0, 202602), bonusOf(1, 202601), bonusOf(1, 202602), bonusOf(4_999, 202602)]).toEqual([1, 2, 0, 5_000]);
	});
	it('kimseye yazılamayan giriş sessizce kaybolmaz', () => {
		const r = run({
			persons: [person(1)],
			entries: [wage(1, 50_000), extra(T.misc, { 202602: 5_000 }, { scope: { jobId: 99 }, method: 'distribute' })]
		});
		expect(r.warnings).toMatchObject([{ code: 'no_match', month: 202602, value: 500_000 }]);
	});
	it('gün sayımı', () => {
		expect(paidDays(202702, '2020-01-01', null)).toBe(30);
		expect(paidDays(202702, '2027-02-15', null)).toBe(14);
		expect(paidDays(202708, '2027-08-07', null)).toBe(25);
		expect(paidDays(202708, '2020-01-01', '2027-08-31')).toBe(30);
		expect(paidDays(202708, '2027-09-01', null)).toBe(0);
		expect(paidDays(202703, '2020-01-01', null, [{ from: '2027-01-10', to: '2027-03-15' }])).toBe(16);
	});
});

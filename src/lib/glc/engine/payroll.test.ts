import { describe, expect, it } from 'vitest';
import rows from './fixtures/bordro.json' with { type: 'json' };
import { FULL_TIME, INTERN, LEGAL_2026, LEGAL_2027, RETIRED } from './fixtures/legal-2026.js';
import { calcMonth, type MonthResult } from './payroll.js';

const WORK: Record<string, number> = { 'Tam zamanlı': FULL_TIME, Emekli: RETIRED, Stajyer: INTERN };

/** "Beklenen" sayfasının sütun sırası */
const columns = (r: MonthResult) => {
	const { treasury = 0, disabled = 0, rd_sgk = 0, rd_tax = 0, rd_stamp = 0 } = r.incentives;
	return {
		'Brüt toplam': r.gross,
		'SGK matrahı': r.sgkBase,
		'Bu ay oluşan devir': r.carryOut1,
		'İşçi SGK': r.employeeSgk,
		'İşçi işsizlik': r.employeeUnemployment,
		'Vergi matrahı': r.taxBase,
		'Biriken matrah': r.cumulativeTaxBase,
		'Hesaplanan vergi': r.computedTax,
		'Vergi istisnası': r.taxExemption,
		'Kesilen vergi': r.tax,
		'Damga istisnası': r.stampExemption,
		'Kesilen damga': r.stamp,
		Net: r.net,
		'İşveren SGK': r.employerSgk,
		'İşveren işsizlik': r.employerUnemployment,
		'Hazine teşviki': treasury,
		'Diğer SGK teşviki': disabled + rd_sgk,
		'Vergi teşviki': rd_tax,
		'Damga teşviki': rd_stamp,
		'İşverene maliyet': r.cost
	};
};

describe('onaylı senaryoların aylık bordrosu, kuruşu kuruşuna', () => {
	it.each(rows.map((r) => [`${r.no}. ${r.name}, ${r.month}`, r] as const))('%s', (_, r) => {
		const legal = r.month >= 202701 ? LEGAL_2027 : LEGAL_2026;
		const result = calcMonth(
			{
				gross: r.wage + r.bonus + r.other,
				sgk: r.wage + r.bonus + r.otherSgk,
				tax: r.wage + r.bonus + r.otherTax,
				stamp: r.wage + r.bonus + r.otherStamp,
				carryable: r.bonus
			},
			{
				month: r.month,
				legal,
				rates: legal.sgk[WORK[r.work]],
				sgkDays: r.days,
				previousTaxBase: r.previousTaxBase,
				carry1: r.carry1,
				carry2: r.carry2,
				taxDeduction: r.deduction
			},
			{
				treasury: r.treasury,
				disabled: r.disabled ? 1_000_000 : 0,
				rdTime: r.rdTime,
				rdSgk: 500_000,
				rdTax: r.rdTax,
				rdStamp: 1_000_000
			}
		);
		const got = columns(result);
		const want = Object.fromEntries(Object.keys(got).map((k, i) => [k, r.expected[i]]));
		expect(got).toEqual(want);
	});
});

describe('Ar-Ge gelir vergisi teşviki', () => {
	it('iki oran ara yuvarlama olmadan uygulanır', () => {
		const rates = LEGAL_2026.sgk[FULL_TIME];
		for (let n = 0; n < 2_000; n++) {
			const gross = 5_000_000 + n * 7_919;
			const rdTime = 333_333 + n * 331;
			const r = calcMonth(
				{ gross, sgk: gross, tax: gross, stamp: gross, carryable: 0 },
				{ month: 202601, legal: LEGAL_2026, rates, sgkDays: 30, previousTaxBase: 0, carry1: 0, carry2: 0, taxDeduction: 0 },
				{ rdTime, rdTax: 950_000 }
			);
			const exact = (2n * BigInt(r.tax) * 950_000n * BigInt(rdTime) + 10n ** 12n) / (2n * 10n ** 12n);
			expect(r.incentives.rd_tax).toBe(Number(exact));
		}
	});
});

import { mulDiv, PPM } from './money.js';
import { monthOf } from './month.js';

export interface SgkRates {
	employee: number;
	employeeUnemployment: number;
	employer: number;
	employerUnemployment: number;
}

export interface TaxBracket {
	/** Matrah üst sınırı, kuruş; son dilimde null */
	upTo: number | null;
	rate: number;
}

export type OvertimeType = 'extra_hours' | 'weekday' | 'weekend' | 'holiday';

/** Bir ayın yasal tutarları. Hiçbiri programa sabit yazılmaz; tarih aralıklı tablolardan gelir. */
export interface Legal {
	minWage: number;
	sgkCeiling: number;
	stampRate: number;
	brackets: TaxBracket[];
	/** Asgari ücret istisnasında kullanılan genel (tam zamanlı) işçi payı oranları */
	general: SgkRates;
	/** Çalışma şekli kimliğine göre */
	sgk: Record<number, SgkRates>;
	mealSgkDaily: number;
	mealTaxDaily: number;
	/** Aylık SGK istisnası, brüt asgari ücretin oranı (özel sağlık + bireysel emeklilik) */
	healthSgkRate: number;
	/** Gelir vergisi indirimi, aylık ücretin oranı (özel sağlık + hayat) */
	premiumTaxRate: number;
	nurseryTaxRate: number;
	childSgkRate: number;
	childTaxAmount: number;
	severanceCeiling: number;
	overtime: Record<OvertimeType, number>;
	/** Aylık çalışma saati (225), saatin yüzde biri */
	monthlyHours: number;
	/** Genel tatilde sayılan en az saat (7,5), saatin yüzde biri */
	holidayMinHours: number;
	/** Hafta içi fazla mesainin yıllık sınırı (270), saatin yüzde biri */
	yearlyOvertimeHours: number;
}

/** Biriken matrahın vergisi; kuruş × ppm cinsinden, yuvarlanmamış */
function rawTax(base: number, brackets: TaxBracket[]): number {
	let tax = 0;
	let from = 0;
	for (const b of brackets) {
		const to = b.upTo ?? Infinity;
		if (base <= from) break;
		tax += (Math.min(base, to) - from) * b.rate;
		from = to;
	}
	return tax;
}

/** Ayın gelir vergisi: biriken matrahın vergisindeki artış, kuruşa yuvarlanmış */
export const incomeTax = (previous: number, base: number, brackets: TaxBracket[]) =>
	base <= 0 ? 0 : mulDiv(rawTax(previous + base, brackets) - rawTax(previous, brackets), 1, PPM);

/** Asgari ücretin aylık gelir vergisi matrahı */
export const minWageBase = ({ minWage, general }: Legal) => minWage - mulDiv(minWage, general.employee, PPM) - mulDiv(minWage, general.employeeUnemployment, PPM);

/**
 * Asgari ücretin o aydaki gelir vergisi: yıl başından birikir, eksik günde de tamdır.
 * @param previous Yılın önceki aylarının matrahı; verilmezse asgari ücret yıl boyunca aynı sayılır
 */
export function minWageTax(m: number, legal: Legal, previous = minWageBase(legal) * (monthOf(m) - 1)): number {
	return incomeTax(previous, minWageBase(legal), legal.brackets);
}

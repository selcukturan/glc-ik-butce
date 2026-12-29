import type { Legal } from '../legal.js';

/** 2026 yasal tutarları (kuruş ve ppm). Yalnızca testlerde kullanılır. */
export const FULL_TIME = 1;
export const RETIRED = 2;
export const INTERN = 3;

const general = { employee: 140_000, employeeUnemployment: 10_000, employer: 217_500, employerUnemployment: 20_000 };

export const LEGAL_2026: Legal = {
	minWage: 3_303_000,
	sgkCeiling: 29_727_000,
	stampRate: 7_590,
	brackets: [
		{ upTo: 19_000_000, rate: 150_000 },
		{ upTo: 40_000_000, rate: 200_000 },
		{ upTo: 150_000_000, rate: 270_000 },
		{ upTo: 530_000_000, rate: 350_000 },
		{ upTo: null, rate: 400_000 }
	],
	general,
	sgk: {
		[FULL_TIME]: general,
		[RETIRED]: { employee: 75_000, employeeUnemployment: 0, employer: 247_500, employerUnemployment: 0 },
		[INTERN]: { employee: 0, employeeUnemployment: 0, employer: 60_000, employerUnemployment: 0 }
	},
	mealSgkDaily: 30_000,
	mealTaxDaily: 30_000,
	healthSgkRate: 300_000,
	premiumTaxRate: 150_000,
	nurseryTaxRate: 500_000,
	childSgkRate: 20_000,
	childTaxAmount: 39_388,
	severanceCeiling: 7_372_987,
	overtime: { extra_hours: 1_250_000, weekday: 1_500_000, weekend: 1_500_000, holiday: 2_000_000 },
	monthlyHours: 22_500,
	holidayMinHours: 750,
	yearlyOvertimeHours: 27_000
};

/** 2027: yalnızca asgari ücret ve SGK tavanı açıklandı, vergi dilimleri 2026'nın */
export const LEGAL_2027: Legal = { ...LEGAL_2026, minWage: 4_296_600, sgkCeiling: 38_669_400 };

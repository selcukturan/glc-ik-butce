import type { Legal, OvertimeType, SgkRates, TaxBracket } from '../engine/legal.js';
import { raise } from '../engine/money.js';
import { daysIn, monthOf, monthRange, yearOf, type YM } from '../engine/month.js';
import { LEGAL_AMOUNTS, LEGAL_RATES, OVERTIME_TYPES } from '../sheets/definitions.js';
import { fold } from '../sheets/types.js';
import type { legalValues, sgkRates, taxBrackets } from './db/schema.js';

// Tarih aralıklı yasal tablolardan ayın tutarları. Ayın tutarı bulunamazsa son bilinen tutar, "Tahmini artış" oranıyla
// yıl yıl artırılarak kullanılır.

interface Valid {
	validFrom: string;
	validTo: string | null;
}
export interface LegalTables {
	values: (typeof legalValues.$inferSelect)[];
	sgk: (typeof sgkRates.$inferSelect)[];
	brackets: (typeof taxBrackets.$inferSelect)[];
	/** Yıl → artış oranı, ppm */
	estimates: Map<number, number>;
	workTypes: { id: number; name: string }[];
}

const pad = (n: number) => String(n).padStart(2, '0');
const firstDay = (m: YM) => `${yearOf(m)}-${pad(monthOf(m))}-01`;
const lastDay = (m: YM) => `${yearOf(m)}-${pad(monthOf(m))}-${daysIn(m)}`;

/**
 * Ayda geçerli satır; ay içinde değiştiyse yenisi. Yoksa en son bilinen satır ve onun son yılı döner. Bütün satırlar
 * aydan sonraysa ilki kullanılır.
 */
export function validIn<T extends Valid>(rows: T[], m: YM): { row: T; knownYear: number | null } | null {
	const sorted = [...rows].sort((a, b) => (a.validFrom < b.validFrom ? 1 : -1));
	const started = sorted.filter((r) => r.validFrom <= lastDay(m));
	const valid = started.find((r) => r.validTo === null || r.validTo >= firstDay(m));
	if (valid) return { row: valid, knownYear: null };
	if (started.length) return { row: started[0], knownYear: Number(started[0].validTo!.slice(0, 4)) };
	return sorted.length ? { row: sorted.at(-1)!, knownYear: null } : null;
}

export type LegalNotice = { code: 'legal_estimated' | 'legal_no_estimate'; year: number; name: string };

export function buildLegal(tables: LegalTables, first: YM, last: YM): { of: (m: YM) => Legal; missing: string[]; notices: LegalNotice[] } {
	const missing = new Set<string>();
	const notices = new Map<string, LegalNotice>();

	/** Bilinen yıldan sonraki her yılın artışı */
	const grow = (value: number, knownYear: number | null, m: YM, name: string): number => {
		if (knownYear === null) return value;
		let out = value;
		for (let y = knownYear + 1; y <= yearOf(m); y++) {
			const rate = tables.estimates.get(y);
			const code = rate === undefined ? 'legal_no_estimate' : 'legal_estimated';
			notices.set(`${code}/${y}/${name}`, { code, year: y, name });
			out = raise(out, rate ?? 0);
		}
		return out;
	};
	const byKey = Map.groupBy(tables.values, (r) => r.key);
	const amounts = new Map(LEGAL_AMOUNTS.map((a) => [a.value, a]));
	const value = (key: string, m: YM): number => {
		const label = amounts.get(key)?.label ?? [...LEGAL_RATES, ...OVERTIME_TYPES].find((o) => o.value === key)?.label ?? key;
		const found = validIn(byKey.get(key) ?? [], m);
		if (!found) {
			missing.add(label);
			return 0;
		}
		return amounts.get(key)?.type === 'money' ? grow(found.row.value, found.knownYear, m, label) : found.row.value;
	};

	const sgkOf = (rows: LegalTables['sgk'], m: YM): SgkRates | null => {
		const row = validIn(rows, m)?.row;
		if (!row || row.employer === null || row.employee === null) return null;
		return { employee: row.employee, employeeUnemployment: row.employeeUnemployment ?? 0, employer: row.employer, employerUnemployment: row.employerUnemployment ?? 0 };
	};
	const sgkRows = Map.groupBy(tables.sgk, (r) => r.workTypeId);
	const fullTime = tables.workTypes.find((w) => fold(w.name) === fold('Tam zamanlı'))?.id ?? tables.sgk.find((r) => (r.employeeUnemployment ?? 0) > 0)?.workTypeId;

	const brackets = (m: YM): TaxBracket[] => {
		// Dilimler başlangıç tarihiyle bir takımdır
		const sets = [...Map.groupBy(tables.brackets, (b) => b.validFrom).values()].map((rows) => ({ validFrom: rows[0].validFrom, validTo: rows[0].validTo, rows }));
		const found = validIn(sets, m);
		if (!found) {
			missing.add('Vergi dilimleri');
			return [{ upTo: null, rate: 0 }];
		}
		return found.row.rows
			.map((b) => ({ upTo: b.upTo === null ? null : grow(b.upTo, found.knownYear, m, 'Vergi dilimleri'), rate: b.rate }))
			.sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
	};

	const build = (m: YM): Legal => {
		const sgk: Record<number, SgkRates> = {};
		for (const [id, rows] of sgkRows) {
			const rates = sgkOf(rows, m);
			if (rates) sgk[id] = rates;
		}
		const general = fullTime === undefined ? undefined : sgk[fullTime];
		if (!general) missing.add('SGK oranları (Tam zamanlı)');
		return {
			minWage: value('min_wage', m),
			sgkCeiling: value('sgk_ceiling', m),
			stampRate: value('stamp', m),
			brackets: brackets(m),
			general: general ?? { employee: 0, employeeUnemployment: 0, employer: 0, employerUnemployment: 0 },
			sgk,
			mealSgkDaily: value('meal_sgk', m),
			mealTaxDaily: value('meal_tax', m),
			healthSgkRate: value('health_sgk', m),
			premiumTaxRate: value('premium_tax', m),
			nurseryTaxRate: value('nursery_tax', m),
			childSgkRate: value('child_sgk', m),
			// Çocuğun yaşı bilinmez: maliyeti eksik göstermemek için düşük olan (6 yaş üstü) sınır
			childTaxAmount: value('child_tax', m),
			severanceCeiling: value('severance_ceiling', m),
			overtime: Object.fromEntries(OVERTIME_TYPES.map((o) => [o.value, value(o.value, m)])) as Record<OvertimeType, number>,
			monthlyHours: value('monthly_hours', m),
			holidayMinHours: value('holiday_min_hours', m),
			yearlyOvertimeHours: value('yearly_overtime', m)
		};
	};
	// Yılbaşından itibaren: biriken matrahın tahmini ilk hesaplama ayından önceki ayları da ister
	const months = new Map(monthRange(yearOf(first) * 100 + 1, last).map((m) => [m, build(m)]));
	return { of: (m) => months.get(m)!, missing: [...missing], notices: [...notices.values()] };
}

/** Aylar yyyyaa tam sayısıdır: Eylül 2027 = 202709. Günler 'yyyy-aa-gg' metnidir; saat dilimi karışmaz. */
export type YM = number;

export const ym = (year: number, month: number): YM => year * 100 + month;
export const yearOf = (m: YM) => Math.floor(m / 100);
export const monthOf = (m: YM) => m % 100;

export function addMonths(m: YM, n: number): YM {
	const i = yearOf(m) * 12 + (monthOf(m) - 1) + n;
	return ym(Math.floor(i / 12), (i % 12) + 1);
}

export const monthDiff = (a: YM, b: YM) => (yearOf(b) - yearOf(a)) * 12 + monthOf(b) - monthOf(a);

/** İki uç dahil */
export function monthRange(first: YM, last: YM): YM[] {
	const n = monthDiff(first, last);
	return n < 0 ? [] : Array.from({ length: n + 1 }, (_, i) => addMonths(first, i));
}

export const daysIn = (m: YM) => new Date(Date.UTC(yearOf(m), monthOf(m), 0)).getUTCDate();
export const dateToYm = (iso: string): YM => Number(iso.slice(0, 4)) * 100 + Number(iso.slice(5, 7));
const dayOf = (iso: string) => Number(iso.slice(8, 10));

export interface DateRange {
	from: string;
	/** Dahil; boşsa süresiz */
	to: string | null;
}

/**
 * Ödenen gün: giriş ve çıkış dahil takvim günü, en çok 30; ayın tamamı 30 gündür.
 * `away` bütçe dışı aralıklardır (ücretsiz izin gibi), uçları dahildir.
 */
export function paidDays(m: YM, hire: string, exit: string | null, away: DateRange[] = []): number {
	const n = daysIn(m);
	const clip = (from: string, to: string | null): [number, number] => {
		const f = dateToYm(from);
		const t = to === null ? Infinity : dateToYm(to);
		return [f > m ? n + 1 : f < m ? 1 : dayOf(from), t > m ? n : t < m ? 0 : dayOf(to!)];
	};
	const [start, end] = clip(hire, exit);
	if (end < start) return 0;
	let count = end - start + 1;
	if (away.length) {
		count = 0;
		const ranges = away.map((r) => clip(r.from, r.to));
		for (let d = start; d <= end; d++) if (!ranges.some(([a, b]) => d >= a && d <= b)) count++;
	}
	return count === n ? 30 : Math.min(30, count);
}

/**
 * Tutarlar kuruş, oranlar milyonda bir (ppm) cinsinden tam sayıdır: %21,75 = 217_500, binde 7,59 = 7_590.
 * Yuvarlama kuruşa, yarım kuruş yukarı.
 */
export const PPM = 1_000_000;

/** a × b ÷ c, tam sayıya yuvarlanmış (yarım yukarı). a, b, c ≥ 0 tam sayı. */
export function mulDiv(a: number, b: number, c: number): number {
	const p = a * b;
	if (p <= Number.MAX_SAFE_INTEGER) {
		const r = p % c;
		return (p - r) / c + (r * 2 >= c ? 1 : 0);
	}
	const C = BigInt(c);
	return Number((BigInt(a) * BigInt(b) * 2n + C) / (2n * C));
}

export const rate = (amount: number, ppm: number) => mulDiv(amount, ppm, PPM);
/** Tutar × (1 + oran) */
export const raise = (amount: number, ppm: number) => mulDiv(amount, PPM + ppm, PPM);

/**
 * Toplamı ağırlıklara böler. Bölünmeyen kısım son paya yazılır, toplam değişmez.
 * Ağırlığı 0 olan pay almaz.
 */
export function split(total: number, weights: number[]): number[] {
	const sum = weights.reduce((a, b) => a + b, 0);
	const out = weights.map(() => 0);
	if (sum <= 0) return out;
	let last = -1;
	let used = 0;
	weights.forEach((w, i) => {
		if (w > 0) last = i;
	});
	weights.forEach((w, i) => {
		if (w <= 0 || i === last) return;
		// Çok sayıda payda yuvarlamalar toplamı aşmasın
		out[i] = Math.min(mulDiv(total, w, sum), total - used);
		used += out[i];
	});
	out[last] = total - used;
	return out;
}

/** Eşit dağıtım: kuruş altı atılır, kalan son kişiye yazılır (100.000 ÷ 3 = 33.333,33 + 33.333,33 + 33.333,34) */
export const splitEqual = (total: number, count: number): number[] => Array.from({ length: Math.max(0, count) }, (_, i) => equalPart(total, count, i));

/** Eşit dağıtımda bir kişinin payı (sıra 0'dan başlar) */
export function equalPart(total: number, count: number, at: number): number {
	const share = Math.floor(total / count);
	return at === count - 1 ? total - share * (count - 1) : share;
}

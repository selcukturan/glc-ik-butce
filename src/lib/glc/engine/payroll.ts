import { incomeTax, minWageTax, type Legal, type SgkRates } from './legal.js';
import { mulDiv, rate } from './money.js';
import { monthOf, type YM } from './month.js';

/** Kişinin bir aydaki ödemelerinin toplamı; her kesintiye tabi kısım ayrı */
export interface Totals {
	gross: number;
	sgk: number;
	tax: number;
	stamp: number;
	/** SGK'ya tabi kısmın içinde, tavanı aşınca devreden (prim, ikramiye) */
	carryable: number;
}

export const emptyTotals = (): Totals => ({ gross: 0, sgk: 0, tax: 0, stamp: 0, carryable: 0 });
export const addTotals = (a: Totals, b: Totals): Totals => ({
	gross: a.gross + b.gross,
	sgk: a.sgk + b.sgk,
	tax: a.tax + b.tax,
	stamp: a.stamp + b.stamp,
	carryable: a.carryable + b.carryable
});

export interface Incentives {
	/** Hazine teşviki: SGK matrahının oranı (2 puan = 20_000) */
	treasury?: number;
	/** Engelli: asgari ücret üzerinden işveren SGK payının oranı (1 = 1_000_000) */
	disabled?: number;
	/** Asgari ücret desteği, prim günü başına kuruş */
	minWageDaily?: number;
	/** İlave istihdam: kalan işveren SGK payının oranı */
	employment?: number;
	/** Ar-Ge'de geçen süre ve teşvik oranları */
	rdTime?: number;
	rdSgk?: number;
	rdTax?: number;
	rdStamp?: number;
}

export interface MonthContext {
	month: YM;
	legal: Legal;
	rates: SgkRates;
	/** SGK prim günü; tavan güne göre azalır */
	sgkDays: number;
	/** Yıl başından önceki ayın sonuna kadar biriken vergi matrahı */
	previousTaxBase: number;
	/** Aynı ayların asgari ücret matrahı; verilmezse asgari ücret yıl boyunca aynı sayılır */
	previousMinWageBase?: number;
	/** Bir ve iki önceki aydan devreden SGK matrahı */
	carry1: number;
	carry2: number;
	/** Vergi matrahından ayrıca düşülen (engellilik indirimi gibi) */
	taxDeduction?: number;
}

export interface Deductions {
	ceiling: number;
	sgkBase: number;
	employeeSgk: number;
	employeeUnemployment: number;
	taxBase: number;
	computedTax: number;
	taxExemption: number;
	tax: number;
	stampExemption: number;
	stamp: number;
	net: number;
}

export type IncentiveKind = 'treasury' | 'disabled' | 'min_wage' | 'employment' | 'rd_sgk' | 'rd_tax' | 'rd_stamp';

export interface MonthResult extends Deductions {
	gross: number;
	cumulativeTaxBase: number;
	/** Bu ay oluşan devir: gelecek ayın carry1 değeri */
	carryOut1: number;
	/** Bir önceki aydan gelip kullanılmayan: gelecek ayın carry2 değeri */
	carryOut2: number;
	/** İki ayda kullanılamadığı için silinen */
	carryDropped: number;
	employerSgk: number;
	employerUnemployment: number;
	incentives: Partial<Record<IncentiveKind, number>>;
	/** İşverene maliyet */
	cost: number;
}

const ceilingOf = (c: MonthContext) => mulDiv(c.legal.sgkCeiling, c.sgkDays, 30);

/** İşçi kesintileri ve net. Netten brüte arama bunu çok kez çağırır, bu yüzden yalındır. */
export function deduct(t: Totals, c: MonthContext, minTax = minWageTax(c.month, c.legal, c.previousMinWageBase)): Deductions {
	const { legal, rates } = c;
	const ceiling = ceilingOf(c);
	let sgkBase = Math.min(ceiling, t.sgk + c.carry1 + c.carry2);
	// SGK tabanı: prim matrahı günlük asgari ücretin altına inmez. İşçi payı olmayanlarda (stajyer) aranmaz.
	if (sgkBase > 0 && rates.employee > 0) sgkBase = Math.max(sgkBase, mulDiv(legal.minWage, c.sgkDays, 30));
	const employeeSgk = rate(sgkBase, rates.employee);
	const employeeUnemployment = rate(sgkBase, rates.employeeUnemployment);
	const taxBase = Math.max(0, t.tax - employeeSgk - employeeUnemployment - (c.taxDeduction ?? 0));
	const computedTax = incomeTax(c.previousTaxBase, taxBase, legal.brackets);
	const taxExemption = Math.min(computedTax, minTax);
	const tax = computedTax - taxExemption;
	const fullStamp = rate(t.stamp, legal.stampRate);
	const stampExemption = Math.min(fullStamp, rate(legal.minWage, legal.stampRate));
	const stamp = fullStamp - stampExemption;
	return {
		ceiling,
		sgkBase,
		employeeSgk,
		employeeUnemployment,
		taxBase,
		computedTax,
		taxExemption,
		tax,
		stampExemption,
		stamp,
		net: t.gross - employeeSgk - employeeUnemployment - tax - stamp
	};
}

export function calcMonth(t: Totals, c: MonthContext, inc: Incentives = {}): MonthResult {
	const d = deduct(t, c);
	const { legal, rates } = c;

	// Devir: önce eski olan kullanılır; yalnızca prim ve ikramiyenin tavanı aşan kısmı devreder
	let room = Math.max(0, d.ceiling - t.sgk);
	const used2 = Math.min(room, c.carry2);
	room -= used2;
	const used1 = Math.min(room, c.carry1);
	const carryOut1 = Math.min(Math.max(0, t.sgk - d.ceiling), t.carryable);

	const employerSgk = rate(d.sgkBase, rates.employer);
	const employerUnemployment = rate(d.sgkBase, rates.employerUnemployment);

	// Teşviklerin toplamı işveren SGK payını, vergi teşvikleri kesilen vergiyi aşamaz
	const incentives: MonthResult['incentives'] = {};
	let left = employerSgk;
	const take = (kind: IncentiveKind, amount: number) => {
		const v = Math.min(left, amount);
		if (v <= 0) return;
		incentives[kind] = v;
		left -= v;
	};
	if (inc.treasury) take('treasury', rate(d.sgkBase, inc.treasury));
	if (inc.disabled) take('disabled', rate(rate(mulDiv(legal.minWage, c.sgkDays, 30), rates.employer), inc.disabled));
	if (inc.rdTime && inc.rdSgk) take('rd_sgk', rate(rate(left, inc.rdSgk), inc.rdTime));
	if (inc.employment) take('employment', rate(left, inc.employment));
	if (inc.minWageDaily) take('min_wage', inc.minWageDaily * c.sgkDays);
	if (inc.rdTime && inc.rdTax && d.tax > 0) {
		// Ücretin brüt asgari ücretin 40 katını aşan kısmı teşvik dışıdır
		const cap = legal.minWage * 40;
		const share = t.gross > cap ? mulDiv(d.tax, cap, t.gross) : d.tax;
		// İki oran tek bölmede uygulanır: ara yuvarlama kuruş kaydırır
		incentives.rd_tax = mulDiv(share, inc.rdTax * inc.rdTime, 1_000_000_000_000);
	}
	if (inc.rdTime && inc.rdStamp && d.stamp > 0) incentives.rd_stamp = rate(rate(d.stamp, inc.rdStamp), inc.rdTime);

	const discount = Object.values(incentives).reduce((a, b) => a + b, 0);
	return {
		...d,
		gross: t.gross,
		cumulativeTaxBase: c.previousTaxBase + d.taxBase,
		carryOut1,
		carryOut2: c.carry1 - used1,
		carryDropped: c.carry2 - used2,
		employerSgk,
		employerUnemployment,
		incentives,
		cost: t.gross + employerSgk + employerUnemployment - discount
	};
}

/** Vergi matrahı her Ocak'ta sıfırdan başlar */
export const startingTaxBase = (m: YM, cumulative: number) => (monthOf(m) === 1 ? 0 : cumulative);

/**
 * Netten brüte: `before` toplamının üstüne eklenince neti tam `net` kadar artıran en küçük brüt.
 * `parts` brüt tutarın kesintilere tabi kısımlarını verir (istisna, indirim).
 */
export function grossUp(net: number, before: Totals, c: MonthContext, parts: (gross: number) => Totals): number {
	if (net <= 0) return 0;
	const minTax = minWageTax(c.month, c.legal, c.previousMinWageBase);
	const target = net + (before.gross === 0 ? 0 : deduct(before, c, minTax).net);
	const netOf = (g: number) => deduct(addTotals(before, parts(g)), c, minTax).net;

	// Kaba arama (ikiye bölme). Yuvarlama nedeniyle net, brütle birkaç kuruş dalgalanır; sonra geriye taranır.
	let low = 0;
	let high = Math.max(net, 100);
	while (netOf(high) < target) {
		low = high;
		high *= 2;
		if (high > 1e14) throw new Error('grossUp: brüt bulunamadı');
	}
	while (high - low > 1) {
		const mid = Math.floor((low + high) / 2);
		if (netOf(mid) >= target) high = mid;
		else low = mid;
	}
	let best = high;
	for (let g = high - 1; g >= Math.max(0, high - 20); g--) if (netOf(g) >= target) best = g;
	return best;
}

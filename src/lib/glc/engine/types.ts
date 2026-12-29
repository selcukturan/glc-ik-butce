import type { Legal, OvertimeType } from './legal.js';
import type { IncentiveKind } from './payroll.js';
import type { DateRange, YM } from './month.js';

export type Treatment = 'taxed' | 'exempt' | 'limit' | 'deduct';

/** İstisna sınırı ya da özel hesabı olan türler; geri kalanı 'other' */
export type PaymentKind = 'wage' | 'overtime' | 'bonus' | 'meal' | 'health' | 'pension' | 'life' | 'child' | 'nursery' | 'severance' | 'family' | 'other';

export interface EnginePaymentType {
	id: number;
	kind: PaymentKind;
	group: 'recurring' | 'extra';
	sgk: Treatment;
	tax: Treatment;
	stamp: Treatment;
	/** Eksik günde azalır mı? */
	prorated: boolean;
	/** SGK tavanını aşan kısım devreder mi? */
	carries: boolean;
	/** Toplu girişlerde bu ödemeyi almayan görev tipleri */
	closedJobTypes: number[];
}

export interface EnginePerson {
	id: number;
	companyId: string;
	organizationId: number;
	jobId: number;
	jobTypeId: number;
	classId: number;
	workTypeId: number;
	hireDate: string;
	exitDate: string | null;
	/** Kısmi çalışma oranı, ppm; tam zamanlıda 1_000_000 */
	partRatio: number;
	/** Oranların toplamı 1_000_000; kuruş farkı sonuncuya yazılır */
	splits: { costCenterId: number; rate: number }[];
	/** İlk hesaplama ayından önceki ayın sonunda */
	taxBase: number;
	carry1: number;
	carry2: number;
	/** Bütçe dışı aralıklar */
	away: DateRange[];
	/** Bordro icmali kontrolü: ödenen gün (30 üzerinden) tarihlerden bulunmaz, icmaldeki gün kullanılır */
	days?: number;
	/** Bordro icmali kontrolü: engellilik indirimi ve matrahtan diğer indirimler */
	taxDeduction?: number;
	incentives: { kind: IncentiveKind; until: string | null; rdTime: number; education: number }[];
}

/** Boş alan ölçüt değildir; dolu alanların hepsine uyan kişiler alınır */
export interface Scope {
	personId?: number | null;
	companyId?: string | null;
	organizationId?: number | null;
	costCenterId?: number | null;
	classId?: number | null;
	jobId?: number | null;
	jobTypeId?: number | null;
}

export type EntryKind = 'recurring' | 'extra' | 'unassigned' | 'overtime';
export type Method = 'person' | 'distribute' | 'unit';

export interface EngineEntry {
	id: number;
	kind: EntryKind;
	paymentTypeId: number;
	scope: Scope;
	excludeJobTypes: number[];
	excludeJobs: number[];
	excludePersons: number[];
	/** Kapalı görev tipinde ya da kısmi zamanlı olsa da dahil edilenler */
	includePersons: number[];
	method: Method;
	net: boolean;
	/** Yinelenen: başlangıç ayı ve aylık tutar (daily ise günlük) */
	startMonth: YM | null;
	amount: number;
	/** Yemek: tutar günlüktür, iş günüyle çarpılır */
	daily: boolean;
	/** Ek ödeme: ay → tutar. Fazla mesai: ay → saatin yüzde biri */
	months: Record<number, number>;
	/** Yıllık tutar 12 aya eşit bölünür */
	annual: { year: number; amount: number } | null;
	/** Kişisi belli olmayan ödemede kişi sayısı; months kişi başı tutardır */
	people: number;
	overtimeType: OvertimeType | null;
	/** Fazla mesaide toplam saat kişilere bölünür */
	hoursTotal: boolean;
	weighted: boolean;
	/** Bu aya kadarki (dahil) zamlar eklenmez: izinden dönüşte girilen ücret */
	raiseAfter: YM | null;
	fromPayroll: boolean;
}

export interface Raise {
	month: YM;
	/** Boşsa genel oran */
	jobId: number | null;
	recurring: number | null;
	extra: number | null;
}

export interface CompanyIncentive {
	companyId: string;
	kind: IncentiveKind;
	/** ppm; asgari ücret desteğinde gün başına kuruş */
	value: number;
	from: string;
	to: string | null;
}

/** 'p:12' ödeme türü, 'sgk' ve 'unemployment' işveren payları, 'i:treasury' teşvik */
export type ItemKey = `p:${number}` | 'sgk' | 'unemployment' | `i:${IncentiveKind}`;

export interface ResolvedItem {
	/** Sonuç satırına yazılan kimlik */
	id: number;
	budgetCodeId: number | null;
}

export interface BudgetInput {
	firstMonth: YM;
	lastMonth: YM;
	/** Bütçe yılından sonra kaç yıl */
	followingYears: number;
	/** İlk hesaplama yılının Ocak ayından itibaren her ay için çağrılır */
	legal: (m: YM) => Legal;
	workdays: Record<number, number>;
	persons: EnginePerson[];
	entries: EngineEntry[];
	types: EnginePaymentType[];
	raises: Raise[];
	/** Toplu fazla mesaiye girmeyen çalışma şekilleri */
	noBulkOvertime: number[];
	weights: { jobId: number | null; personId: number | null; value: number }[];
	limitYearlyOvertime: boolean;
	incentives: CompanyIncentive[];
	resolve: (item: ItemKey, costCenterId: number, classId: number) => ResolvedItem;
	/** Yıllık oran, ppm; girilmemişse null */
	inflation: (budgetCodeId: number | null, year: number) => number | null;
}

export interface Line {
	month: YM;
	costCenterId: number;
	item: number;
	/** Teşviklerde eksi */
	amount: number;
	/** Sonucu belirleyen kural; bkz. rule.ts */
	rule: string;
}

export interface PersonMonth {
	month: YM;
	days: number;
	sgkBase: number;
	/** Bu ay oluşan ve bu ay kullanılan devir */
	carryNew: number;
	carryUsed: number;
	cost: number;
}

export type WarningCode =
	'no_wage' | 'below_min_wage' | 'no_match' | 'no_workdays' | 'no_rates' | 'no_tax_base' | 'yearly_overtime' | 'incentive_ended' | 'joiner_filled';

export interface Warning {
	code: WarningCode;
	personId?: number;
	entryId?: number;
	month?: YM;
	/** Tutar ya da saat */
	value?: number;
}

export interface PersonResult {
	personId: number;
	/** Son hesaplanan ayın sonunda yıl içinde biriken vergi matrahı */
	taxBase: number;
	months: PersonMonth[];
	lines: Line[];
	warnings: Warning[];
}

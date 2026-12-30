import { PERSON_COLUMNS } from './definitions.js';
import type { Column, RowError, ScreenDef } from './types.js';

/**
 * Bordro icmalinin sütunları. Kişi sütunları personel listesininkilerdir; her yinelenen ödemenin "ödenen" ve "tam tutar",
 * her ek ödemenin tek sütunu kurumun ödeme türlerinden üretilir. Anahtar, icmaldeki tutarın kayıttaki adıdır (persons.payroll).
 */
export interface PayrollType {
	id: number;
	name: string;
	group: 'recurring' | 'extra';
	kind: string;
}

/** İcmalin yazdığı ekranlar: kişileri ekler ve günceller, ödemesi olmayanı bütçe dışına alır, ödemeleri taşır. Yükleyenin bunlarda da yetkisi olmalı. */
export const PAYROLL_WRITES = [
	['butce.veri.personel', 'create'],
	['butce.veri.personel', 'update'],
	['butce.veri.disi', 'create'],
	['butce.hesap.yinelenen', 'create'],
	['butce.hesap.yemek_sigorta', 'create']
] as const;

const money = (key: string, header: string, o: Partial<Column> = {}): Column => ({ key, header, type: 'money', ...o });
const INFO = 'Yalnızca bilgi ve karşılaştırma içindir, bütçeye taşınmaz.';

/** Uygulamanın hesabıyla karşılaştırılan sütunlar */
export const COMPARED: Column[] = [
	money('sgkBase', 'SGK matrahı'),
	money('employeeSgk', 'İşçi SGK payı'),
	money('employeeUnemployment', 'İşçi işsizlik payı'),
	money('employerSgk', 'İşveren SGK payı'),
	money('employerUnemployment', 'İşveren işsizlik payı'),
	money('incentive', 'SGK teşviki'),
	money('monthTaxBase', 'Gelir vergisi matrahı'),
	money('computedTax', 'Hesaplanan gelir vergisi'),
	money('taxExemption', 'Gelir vergisi asgari ücret istisnası'),
	money('tax', 'Kesilen gelir vergisi'),
	money('stampBase', 'Damga vergisi matrahı'),
	money('stampExemption', 'Damga vergisi asgari ücret istisnası'),
	money('stamp', 'Kesilen damga vergisi'),
	money('gross', 'Brüt toplam'),
	money('netPaid', 'Net ödeme'),
	money('cost', 'İşverene toplam maliyet')
];
const comparedAt = (from: string, to?: string) => {
	const at = (k: string) => COMPARED.findIndex((c) => c.key === k);
	return COMPARED.slice(at(from), to ? at(to) : undefined).map((c) => ({ ...c, note: INFO }));
};

export function payrollColumns(types: PayrollType[]): Column[] {
	const wage = types.find((t) => t.kind === 'wage');
	const recurring = types.filter((t) => t.group === 'recurring' && t !== wage);
	const place = PERSON_COLUMNS.map((c) => (c.key === 'code' ? { ...c, required: true, note: 'Şirket içinde tekrar etmeyen numara. Baştaki sıfırlar korunur.' } : c));
	return [
		...place,
		{ key: 'expectedDays', header: 'Olması gereken SGK günü', type: 'int', required: true, max: 30, note: 'Tam ay için 30, kısmi zamanlıda çalışma oranına göre.' },
		{ key: 'paidDays', header: 'Ödenen SGK günü', type: 'int', required: true, max: 30, note: 'O ay bildirilen gün.' },
		{
			key: 'net',
			header: 'Ücret brüt mü net mi',
			type: 'bool',
			options: [
				{ value: 'true', label: 'Net' },
				{ value: 'false', label: 'Brüt' }
			],
			required: true
		},
		...(wage
			? [
					money(`paid:${wage.id}`, `${wage.name}, ödenen`, { required: true, note: 'O ay ödenen tutar. Net ücretlide net yazılır.' }),
					money(`full:${wage.id}`, `${wage.name}, tam tutar`, { note: '30 günlük tutar. Boşsa ödenen ÷ ödenen gün × olması gereken gün.' })
				]
			: []),
		money('wageGross', 'Temel ücretin brütü (net ücretlide)', { note: INFO }),
		...recurring.flatMap((t) => [
			money(`paid:${t.id}`, `${t.name}, ödenen`, { note: 'O ay ödenen brüt tutar.' }),
			money(`full:${t.id}`, `${t.name}, tam tutar`, { note: 'Bütçeye taşınan 30 günlük tutar. Boşsa hesaplanır.' })
		]),
		money('mealDaily', 'Günlük net yemek tutarı', { note: 'Doluysa yemek ekranına günlük net tutar olarak taşınır.' }),
		...types.filter((t) => t.group === 'extra').map((t) => money(`paid:${t.id}`, t.name, { note: INFO })),
		money('taxBase', 'Biriken gelir vergisi matrahı', { note: 'Yıl başından o ayın sonuna kadar. Boşsa uygulama tahmin eder.' }),
		money('carryIn', 'Önceki aydan devreden SGK matrahı'),
		money('carryOut', 'Bu ayda oluşan SGK matrah devri'),
		...comparedAt('sgkBase', 'monthTaxBase'),
		money('disability', 'Engellilik indirimi', { note: INFO }),
		money('otherDeductions', 'Matrahtan diğer indirimler', { note: INFO }),
		...comparedAt('monthTaxBase', 'netPaid'),
		money('withheld', 'Diğer kesintiler', { note: 'İcra, avans, bireysel emeklilik gibi.' }),
		...comparedAt('netPaid'),
		{ key: 'remark', header: 'Açıklama', type: 'text', note: 'Yalnızca dosyada kalır, kaydedilmez.' }
	];
}

export const PAYROLL_HELP = [
	'Hesaplanacak ilk aydan önceki ayın bordrosu; her kişi bir satırdır. Tutarlar TL’dir, ödeme yoksa hücre boş kalır.',
	'Yinelenen ödemelerin tam tutarı bütçe ekranlarına "kontrol bekliyor" olarak taşınır. Ek ödemeler, vergiler ve SGK yalnızca bilgi ve karşılaştırma içindir.',
	'Şablon kişi bilgilerini de içerir; personel listesini ayrıca yüklemek gerekmez.',
	'Kendi dosyanızı da yükleyebilirsiniz: tanınmayan sütunlar bir kez eşlenir, eşleme saklanır.'
];

export const payrollScreen = (types: PayrollType[]): ScreenDef => ({
	resource: 'butce.veri.icmal',
	file: 'bordro-icmali',
	title: 'Bordro icmali',
	help: PAYROLL_HELP,
	sheets: [{ key: 'payroll', name: 'Bordro icmali', columns: payrollColumns(types) }]
});

/** İcmalde ödenen tutar. Net ücretlide icmaldeki brüt karşılık kullanılır; o boşsa net tutar brüte çevrilir. */
export function paidAmount(payroll: Record<string, number>, type: Pick<PayrollType, 'id' | 'kind'>): { amount: number; net: boolean } {
	const paid = payroll[`paid:${type.id}`] ?? 0;
	if (type.kind !== 'wage') return { amount: paid, net: false };
	return payroll.wageGross ? { amount: payroll.wageGross, net: false } : { amount: paid, net: Boolean(payroll.wageIsNet) };
}

/** Yok sayılan sütunun eşlemesi */
export const IGNORE = 'ignore';

export interface PayrollPreview {
	/** Dosyadaki sütun → hedef sütunun anahtarı; '' henüz eşlenmemiş */
	mapping: Record<string, string>;
	create: number;
	update: number;
	entries: number;
	estimated: number;
	/** Yeniden yazılacak, önceki icmalden gelen ödemeler */
	replaced: number;
	/** Personel listesinde olmayan ve dosyada bilgileri eksik olan siciller: kaydedilmez */
	onlyInFile: string[];
	/** Personel listesinde olup icmalde olmayan kişiler */
	onlyInList: string[];
	left: string[];
	away: string[];
	/** Dosyada ödemesi olup elle girilmiş kaydıyla bütçe dışında kalanlar */
	stillAway: string[];
	/** Boş bırakılan zorunlu bilgi sütunları: başlık → kişi sayısı */
	blanks: { header: string; count: number }[];
	errors: (RowError & { line: number })[];
}

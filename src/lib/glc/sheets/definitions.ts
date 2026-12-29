import type { Column, Option, ScreenDef, SheetDef } from './types.js';

// Kolon adları ve sıraları onaylanan XLSX şablonlarınındır; değiştirilirse daha önce indirilen dosyalar okunamaz.

const text = (key: string, header: string, o: Partial<Column> = {}): Column => ({ key, header, type: 'text', ...o });
const ref = (key: string, header: string, name: Column['ref'], o: Partial<Column> = {}): Column => ({ key, header, type: 'ref', ref: name, ...o });
const required = true;

export const BRUT_NET: Option[] = [
	{ value: 'true', label: 'Net' },
	{ value: 'false', label: 'Brüt' }
];
const net = (o: Partial<Column> = {}): Column => ({ key: 'net', header: 'Brüt veya net', type: 'bool', options: BRUT_NET, required, width: 110, ...o });
const METHODS: Option[] = [
	{ value: 'person', label: 'Kişi bazında' },
	{ value: 'distribute', label: 'Dağıtım' },
	{ value: 'unit', label: 'Birim maliyet' }
];
const method = (): Column => ({
	key: 'method',
	header: 'Hesaplama şekli',
	type: 'choice',
	options: METHODS,
	required,
	width: 130,
	initial: 'Kişi bazında',
	note: 'Dağıtım: tutar kişilere bölünür. Birim maliyet: tutar kişi sayısıyla çarpılır.'
});

// ------------------------------------------------------------------ Tanımlar

const simple = (key: string, name: string, header: string, o: Partial<SheetDef> = {}): SheetDef => ({
	key,
	name,
	columns: [text('name', header, { required, width: 300 })],
	keys: ['name'],
	defaultSort: 'name',
	...o
});

export const TREATMENT_OPTIONS: Option[] = [
	{ value: 'taxed', label: 'Tabi' },
	{ value: 'exempt', label: 'İstisna' },
	{ value: 'limit', label: 'Sınıra kadar istisna' },
	{ value: 'deduct', label: 'Sınıra kadar indirim' }
];
export const KIND_OPTIONS: Option[] = [
	{ value: 'wage', label: 'Temel ücret' },
	{ value: 'overtime', label: 'Fazla mesai' },
	{ value: 'bonus', label: 'Prim' },
	{ value: 'meal', label: 'Yemek' },
	{ value: 'health', label: 'Özel sağlık sigortası' },
	{ value: 'pension', label: 'Bireysel emeklilik' },
	{ value: 'life', label: 'Hayat ve ferdi kaza sigortası' },
	{ value: 'child', label: 'Çocuk yardımı' },
	{ value: 'nursery', label: 'Kreş yardımı' },
	{ value: 'severance', label: 'Kıdem tazminatı' },
	{ value: 'family', label: 'Evlenme ve doğum yardımı' },
	{ value: 'other', label: 'Diğer' }
];

const treatment = (key: string, header: string): Column => ({ key, header, type: 'choice', options: TREATMENT_OPTIONS, required, width: 150, initial: 'Tabi' });

export const DEFINITION_SHEETS = {
	companies: {
		key: 'companies',
		name: 'Şirketler',
		keys: ['name'],
		defaultSort: 'name',
		columns: [
			text('name', 'Şirket', { required, width: 260 }),
			{ key: 'treasuryIncentive', header: 'Hazine teşviki', type: 'bool', required, initial: true, note: 'Hazine teşviki açık mı?' },
			{
				key: 'manufacturing',
				header: 'Sektör',
				type: 'bool',
				options: [
					{ value: 'true', label: 'İmalat' },
					{ value: 'false', label: 'İmalat dışı' }
				],
				required,
				initial: false,
				note: 'İmalatta indirim puanı farklıdır.'
			},
			{ key: 'code', header: 'Kod', type: 'code', note: 'Kurumun kendi şirket kodu, isteğe bağlı.' },
			{ key: 'active', header: 'Aktif', type: 'bool', initial: true }
		]
	},
	organizations: {
		key: 'organizations',
		name: 'Organizasyonlar',
		keys: ['companyId', 'name'],
		defaultSort: 'name',
		columns: [ref('companyId', 'Şirket', 'companies', { required, width: 220 }), text('name', 'Organizasyon', { required, width: 300 })]
	},
	costCenters: {
		key: 'costCenters',
		name: 'Maliyet merkezleri',
		keys: ['companyId', 'code'],
		defaultSort: 'code',
		columns: [
			ref('companyId', 'Şirket', 'companies', { required, width: 220 }),
			{ key: 'code', header: 'Kod', type: 'code', required },
			text('name', 'Maliyet merkezi', { required, width: 300 })
		]
	},
	jobTypes: simple('jobTypes', 'Görev tipleri', 'Görev tipi'),
	jobs: simple('jobs', 'Görevler', 'Görev', {
		columns: [text('name', 'Görev', { required, width: 300 }), ref('jobTypeId', 'Görev tipi', 'jobTypes', { required, width: 220 })]
	}),
	classes: simple('classes', 'Personel sınıfları', 'Personel sınıfı'),
	workTypes: simple('workTypes', 'Çalışma şekilleri', 'Çalışma şekli', {
		columns: [
			text('name', 'Çalışma şekli', { required, width: 300 }),
			{ key: 'bulkOvertime', header: 'Toplu fazla mesaide var mı?', type: 'bool', required, initial: true, width: 220 }
		]
	}),
	contractTypes: simple('contractTypes', 'Sözleşme türleri', 'Sözleşme türü'),
	paymentTypes: {
		key: 'paymentTypes',
		name: 'Ödeme türleri',
		keys: ['name'],
		defaultSort: 'name',
		columns: [
			text('name', 'Ödeme türü', { required, width: 260 }),
			{
				key: 'group',
				header: 'Grup',
				type: 'choice',
				options: [
					{ value: 'recurring', label: 'Yinelenen' },
					{ value: 'extra', label: 'Ek' }
				],
				required
			},
			treatment('sgk', 'SGK'),
			treatment('tax', 'Gelir vergisi'),
			treatment('stamp', 'Damga vergisi'),
			{ key: 'prorated', header: 'Eksik günde azalır mı?', type: 'bool', required, initial: true, width: 170 },
			{ key: 'carries', header: 'Tavanı aşan kısım devreder mi?', type: 'bool', required, initial: false, width: 210 },
			{
				key: 'closedJobTypes',
				header: 'Kapalı görev tipleri',
				type: 'refs',
				ref: 'jobTypes',
				width: 200,
				note: 'Bu ödemeyi almayan tipler, noktalı virgülle ayrılır.'
			},
			{
				key: 'kind',
				header: 'Özel hesap',
				type: 'choice',
				options: KIND_OPTIONS,
				width: 190,
				note: 'İstisna sınırı ve ekranı belirler. Boşsa ada göre bulunur, bulunamazsa "Diğer" olur.'
			}
		]
	}
} satisfies Record<string, SheetDef>;

const TANIM_HELP = ['Diğer dosyalar bu tanımlardaki adları kullanır.', 'Bir tanım kullanılıyorsa silinemez; adı değiştirilirse bütün kayıtlarda yeni adıyla görünür.'];

const definition = (resource: string, sheet: SheetDef): ScreenDef => ({
	resource: `butce.tanim.${resource}`,
	file: `tanimlar-${resource.replace(/_/g, '-')}`,
	title: sheet.name,
	help: TANIM_HELP,
	sheets: [sheet]
});

export const DEFINITION_SCREENS = {
	sirket: definition('sirket', DEFINITION_SHEETS.companies),
	organizasyon: definition('organizasyon', DEFINITION_SHEETS.organizations),
	maliyet_merkezi: definition('maliyet_merkezi', DEFINITION_SHEETS.costCenters),
	gorev_tipi: definition('gorev_tipi', DEFINITION_SHEETS.jobTypes),
	gorev: definition('gorev', DEFINITION_SHEETS.jobs),
	personel_sinifi: definition('personel_sinifi', DEFINITION_SHEETS.classes),
	calisma_sekli: definition('calisma_sekli', DEFINITION_SHEETS.workTypes),
	sozlesme_turu: definition('sozlesme_turu', DEFINITION_SHEETS.contractTypes),
	odeme_turu: definition('odeme_turu', DEFINITION_SHEETS.paymentTypes)
};

// ------------------------------------------------------------------ Muhasebe ve bütçe kodları

export const CODES_SCREEN: ScreenDef = {
	resource: 'butce.yonetim.kod',
	file: 'muhasebe-butce-kodlari',
	title: 'Muhasebe ve bütçe kodları',
	help: [
		'Her ödeme türü ve işveren payı bir muhasebe ve bir bütçe koduna bağlanır.',
		'Eşlemede maliyet merkezi ve personel sınıfı boşsa satır herkes için geçerlidir; dolu satır, boş olanın yerine geçer.'
	],
	sheets: [
		{
			key: 'mappings',
			name: 'Eşleme',
			keys: ['item', 'costCenterId', 'classId'],
			defaultSort: 'item',
			columns: [
				ref('item', 'Ödeme türü veya pay', 'items', { required, width: 260 }),
				ref('costCenterId', 'Maliyet merkezi', 'costCenters'),
				ref('classId', 'Personel sınıfı', 'classes'),
				ref('accountCodeId', 'Muhasebe kodu', 'accountCodes', { required }),
				ref('budgetCodeId', 'Bütçe kodu', 'budgetCodes', { required })
			]
		},
		{
			key: 'accountCodes',
			name: 'Muhasebe kodları',
			keys: ['code'],
			defaultSort: 'code',
			columns: [{ key: 'code', header: 'Muhasebe kodu', type: 'code', required }, text('name', 'Ad', { required, width: 300 })]
		},
		{
			key: 'budgetCodes',
			name: 'Bütçe kodları',
			keys: ['code'],
			defaultSort: 'code',
			columns: [{ key: 'code', header: 'Bütçe kodu', type: 'code', required }, text('name', 'Ad', { required, width: 300 })]
		}
	]
};

// ------------------------------------------------------------------ Yasal tutarlar

/** Yasal tutar anahtarları. type birimi verir. */
export const LEGAL_AMOUNTS: (Option & { unit: string; type: 'money' | 'hours' })[] = [
	{ value: 'min_wage', label: 'Brüt asgari ücret', unit: 'TL/ay', type: 'money' },
	{ value: 'sgk_ceiling', label: 'SGK aylık tavanı', unit: 'TL/ay', type: 'money' },
	{ value: 'meal_sgk', label: 'Yemek SGK istisnası (nakit)', unit: 'TL/gün', type: 'money' },
	{ value: 'meal_tax', label: 'Yemek gelir ve damga vergisi istisnası (nakit)', unit: 'TL/gün', type: 'money' },
	{ value: 'severance_ceiling', label: 'Kıdem tazminatı tavanı (hizmet yılı başına)', unit: 'TL/ay', type: 'money' },
	{ value: 'child_tax_young', label: 'Çocuk yardımı gelir vergisi istisnası, 0-6 yaş', unit: 'TL/ay', type: 'money' },
	{ value: 'child_tax', label: 'Çocuk yardımı gelir vergisi istisnası, 6 yaş üstü', unit: 'TL/ay', type: 'money' },
	{ value: 'monthly_hours', label: 'Aylık çalışma saati (fazla mesai böleni)', unit: 'saat', type: 'hours' },
	{ value: 'holiday_min_hours', label: 'Genel tatilde sayılan en az saat', unit: 'saat', type: 'hours' },
	{ value: 'yearly_overtime', label: 'Yıllık fazla mesai sınırı', unit: 'saat', type: 'hours' }
];
export const LEGAL_RATES: Option[] = [
	{ value: 'stamp', label: 'Damga vergisi' },
	{ value: 'health_sgk', label: 'Özel sağlık SGK istisnası (brüt asgari ücrete göre)' },
	{ value: 'premium_tax', label: 'Sigorta primi vergi indirimi (aylık ücrete göre)' },
	{ value: 'nursery_tax', label: 'Kreş gelir vergisi istisnası (brüt asgari ücrete göre)' },
	{ value: 'child_sgk', label: 'Çocuk yardımı SGK istisnası (brüt asgari ücrete göre)' }
];
export const OVERTIME_TYPES: Option[] = [
	{ value: 'extra_hours', label: 'Fazla süreli' },
	{ value: 'weekday', label: 'Hafta içi' },
	{ value: 'weekend', label: 'Hafta tatili' },
	{ value: 'holiday', label: 'Genel tatil' }
];
export const INCENTIVE_OPTIONS: Option[] = [
	{ value: 'treasury', label: 'Hazine teşviki, imalat dışı' },
	{ value: 'treasury_mfg', label: 'Hazine teşviki, imalat' },
	{ value: 'min_wage', label: 'Asgari ücret desteği' },
	{ value: 'disabled', label: 'Engelli çalışan teşviki' },
	{ value: 'rd_sgk', label: 'Ar-Ge SGK teşviki' },
	{ value: 'rd_stamp', label: 'Ar-Ge damga vergisi teşviki' },
	{ value: 'rd_tax', label: 'Ar-Ge gelir vergisi teşviki' },
	{ value: 'employment', label: 'İlave istihdam desteği' }
];

const validity: Column[] = [
	{ key: 'validFrom', header: 'Geçerlilik başlangıcı', type: 'date', required, width: 160 },
	{ key: 'validTo', header: 'Geçerlilik bitişi', type: 'date', note: 'Boşsa süresizdir.', width: 140 },
	text('source', 'Kaynak', { width: 300 })
];

export const LEGAL_SCREEN: ScreenDef = {
	resource: 'butce.parametre.yasal',
	file: 'yasal-tutarlar',
	title: 'Yasal tutarlar',
	help: [
		'Oran ve tutarlar tarih aralığıyla tutulur. Aralık bitince yeni tutar yeni satır olarak eklenir.',
		'Tutarı açıklanmamış yıl için son bilinen tutar kullanılır; "Tahmini artış" sekmesine oran girilirse o oranla artırılır.',
		'Teşvikte şirket boşsa satır bütün şirketler için geçerlidir. Teşvik toplamı kişinin işveren SGK payını ve vergisini aşamaz.',
		'Hazine teşviki şirket tanımındaki "Hazine teşviki" ve "Sektör" alanlarına göre uygulanır.'
	],
	sheets: [
		{
			key: 'amounts',
			name: 'Tutarlar',
			keys: ['key', 'validFrom'],
			defaultSort: '-validFrom',
			columns: [
				{ key: 'key', header: 'Tutar', type: 'choice', options: LEGAL_AMOUNTS, required, width: 340 },
				{ key: 'unit', header: 'Birim', type: 'info', width: 90 },
				{ key: 'value', header: 'Değer', type: 'money', required, width: 130 },
				...validity
			]
		},
		{
			key: 'rates',
			name: 'Oranlar',
			keys: ['key', 'validFrom'],
			defaultSort: 'key',
			columns: [
				{ key: 'key', header: 'Oran', type: 'choice', options: LEGAL_RATES, required, width: 340 },
				{ key: 'value', header: 'Değer', type: 'rate', required, width: 110 },
				...validity
			]
		},
		{
			key: 'sgk',
			name: 'SGK oranları',
			keys: ['workTypeId', 'validFrom'],
			defaultSort: 'workTypeId',
			columns: [
				ref('workTypeId', 'Çalışma şekli', 'workTypes', { required }),
				{ key: 'employee', header: 'İşçi SGK', type: 'rate', max: 1 },
				{ key: 'employeeUnemployment', header: 'İşçi işsizlik', type: 'rate', max: 1 },
				{ key: 'employer', header: 'İşveren SGK', type: 'rate', max: 1 },
				{ key: 'employerUnemployment', header: 'İşveren işsizlik', type: 'rate', max: 1 },
				...validity
			]
		},
		{
			key: 'brackets',
			name: 'Vergi dilimleri',
			keys: ['validFrom', 'upTo'],
			defaultSort: '-validFrom,upTo',
			columns: [
				{ key: 'upTo', header: 'Matrah üst sınırı', type: 'money', width: 160, note: 'Son dilimde boş bırakılır.' },
				{ key: 'rate', header: 'Oran', type: 'rate', required, max: 1 },
				...validity
			]
		},
		{
			key: 'overtime',
			name: 'Fazla mesai katsayıları',
			keys: ['key', 'validFrom'],
			columns: [
				{ key: 'key', header: 'Fazla mesai türü', type: 'choice', options: OVERTIME_TYPES, required, width: 200 },
				{ key: 'value', header: 'Katsayı', type: 'factor', required, max: 10 },
				...validity
			]
		},
		{
			key: 'incentives',
			name: 'Teşvikler',
			keys: ['kind', 'companyId', 'validFrom'],
			defaultSort: 'kind',
			columns: [
				{ key: 'kind', header: 'Teşvik', type: 'choice', options: INCENTIVE_OPTIONS, required, width: 230 },
				ref('companyId', 'Şirket', 'companies', { width: 180, note: 'Boşsa bütün şirketler.' }),
				{ key: 'open', header: 'Açık mı?', type: 'bool', required, initial: true, width: 100 },
				{ key: 'method', header: 'Hesap yöntemi', type: 'info', width: 130 },
				{ key: 'value', header: 'Değer', type: 'factor', width: 110, note: 'Puanda 2, oranda 0,5, günlük tutarda 75,67 gibi.' },
				{ key: 'base', header: 'Uygulandığı tutar', type: 'info', width: 260 },
				...validity
			]
		},
		{
			key: 'personIncentives',
			name: 'Kişi teşvikleri',
			keys: ['personId', 'kind'],
			defaultSort: 'personId',
			columns: [
				ref('personId', 'Sicil no', 'persons', { required }),
				{ key: 'personName', header: 'Ad soyad', type: 'info', width: 180 },
				{
					key: 'kind',
					header: 'Teşvik',
					type: 'choice',
					options: INCENTIVE_OPTIONS.filter((o) => !o.value.startsWith('treasury')),
					required,
					width: 230
				},
				{ key: 'until', header: 'Hak bitiş tarihi', type: 'date', width: 140 },
				{ key: 'rdTime', header: 'Ar-Ge süre oranı', type: 'rate', max: 1, width: 140 },
				{ key: 'education', header: 'Öğrenim oranı', type: 'rate', max: 1, width: 130, note: '%80, %90 veya %95.' }
			]
		},
		{
			key: 'estimates',
			name: 'Tahmini artış',
			keys: ['year'],
			defaultSort: 'year',
			columns: [
				{ key: 'year', header: 'Yıl', type: 'int', required, max: 2100 },
				{ key: 'rate', header: 'Tahmini artış oranı', type: 'rate', required, max: 10, width: 180, note: 'Resmi tutar açıklanınca kullanılmaz.' }
			]
		}
	]
};

// ------------------------------------------------------------------ Personel

const place: Column[] = [
	ref('jobId', 'Görev', 'jobs', { required, width: 170 }),
	ref('jobTypeId', 'Görev tipi', 'jobTypes', { width: 120, note: 'Boşsa görevin tipi kullanılır.' }),
	ref('classId', 'Personel sınıfı', 'classes', { required, width: 140 }),
	ref('workTypeId', 'Çalışma şekli', 'workTypes', { required, width: 130 }),
	ref('contractTypeId', 'Sözleşme türü', 'contractTypes', { width: 140 }),
	{ key: 'weeklyHours', header: 'Haftalık çalışma saati', type: 'hours', required, max: 168, initial: 45, width: 160 },
	{ key: 'partRatio', header: 'Kısmi çalışma oranı', type: 'rate', max: 1, width: 150, note: 'Yalnızca kısmi zamanlıda; örneğin yarım gün için 0,5.' }
];

export const PERSON_COLUMNS: Column[] = [
	ref('companyId', 'Şirket', 'companies', { required, width: 160 }),
	{ key: 'code', header: 'Sicil no', type: 'code', width: 110, note: 'Boş bırakılırsa YENI-0001 gibi geçici bir sicil üretilir.' },
	text('name', 'Ad soyad', { required, width: 180 }),
	{ key: 'hireDate', header: 'İşe giriş tarihi', type: 'date', required, width: 130 },
	{ key: 'exitDate', header: 'İşten çıkış tarihi', type: 'date', width: 140 },
	ref('organizationId', 'Organizasyon', 'organizations', { required, width: 180 }),
	ref('costCenter1Id', 'Maliyet merkezi 1', 'costCenters', { required, width: 140 }),
	{ key: 'rate1', header: 'Oran 1', type: 'rate', required, max: 1, initial: 1, width: 90 },
	ref('costCenter2Id', 'Maliyet merkezi 2', 'costCenters', { width: 140 }),
	{ key: 'rate2', header: 'Oran 2', type: 'rate', max: 1, width: 90 },
	ref('costCenter3Id', 'Maliyet merkezi 3', 'costCenters', { width: 140 }),
	{ key: 'rate3', header: 'Oran 3', type: 'rate', max: 1, width: 90 },
	...place
];

export const PERSON_SCREEN: ScreenDef = {
	resource: 'butce.veri.personel',
	file: 'personel-ve-kadro',
	title: 'Personel ve kadro',
	help: [
		'Bordro icmali şablonu kullanılıyorsa personel listesi ayrıca gerekmez.',
		'Sicil no boş bırakılan kişi yeni sayılır; ödemeleri "Yinelenen ödemeler" ekranında girilir.',
		'İşe alımda kişi sayısı kadar YENI-0001 biçiminde kişi açılır. Ücret, ilk hesaplama ayının zamsız değeridir; aradaki zamlar eklenir.',
		'Çıkışta kişi çıkış günü dahil hesaplanır, sonraki aylarda ödeme yazılmaz.'
	],
	sheets: [
		{ key: 'persons', name: 'Personel', keys: ['companyId', 'code'], defaultSort: 'code', columns: PERSON_COLUMNS },
		{
			key: 'hires',
			name: 'İşe alımlar',
			defaultSort: 'hireDate',
			columns: [
				{ key: 'code', header: 'Sicil no', type: 'info', width: 110 },
				ref('companyId', 'Şirket', 'companies', { required, width: 160 }),
				{ key: 'people', header: 'Kişi sayısı', type: 'int', required, max: 500, initial: 1, width: 100 },
				{ key: 'hireDate', header: 'İşe giriş tarihi', type: 'date', required, width: 130 },
				ref('organizationId', 'Organizasyon', 'organizations', { required, width: 180 }),
				ref('costCenter1Id', 'Maliyet merkezi', 'costCenters', { required, width: 140 }),
				...place,
				net({ initial: false }),
				{ key: 'wage', header: 'Temel ücret, tam ay', type: 'money', required, width: 150 }
			]
		},
		{
			key: 'exits',
			name: 'Çıkışlar',
			keys: ['personId'],
			defaultSort: 'exitDate',
			columns: [
				ref('personId', 'Sicil no', 'persons', { required }),
				{ key: 'personName', header: 'Ad soyad', type: 'info', width: 180, note: 'Yalnızca kontrol içindir.' },
				{ key: 'exitDate', header: 'İşten çıkış tarihi', type: 'date', required, width: 150, note: 'Kişi bu gün dahil hesaplanır.' },
				text('exitReason', 'Neden', { width: 240 })
			]
		}
	]
};

export const ABSENCE_REASONS: Option[] = [
	{ value: 'unpaid_leave', label: 'Ücretsiz izin' },
	{ value: 'zero_wage', label: 'Ücreti 0' },
	{ value: 'left', label: 'İşten ayrılmış' }
];

export const ABSENCE_SCREEN: ScreenDef = {
	resource: 'butce.veri.disi',
	file: 'butce-disi-kisiler',
	title: 'Bütçe dışı kişiler',
	help: [
		'Ücretsiz izindeki, ücreti 0 olan veya işten ayrılmış kişiler. Listedeki kişi başlangıç tarihinden dönüşüne kadar hesaba girmez.',
		'Dönüş tarihi doluysa dönüşteki ücret zorunludur. Girilen ücret dönüş ayının güncel tutarıdır: dönüş ayı dahil önceki zamlar eklenmez, sonrakiler eklenir.'
	],
	sheets: [
		{
			key: 'absences',
			name: 'Bütçe dışı',
			keys: ['personId', 'startDate'],
			defaultSort: 'personId',
			columns: [
				ref('personId', 'Sicil no', 'persons', { required }),
				{ key: 'personName', header: 'Ad soyad', type: 'info', width: 180, note: 'Yalnızca kontrol içindir.' },
				{ key: 'reason', header: 'Neden', type: 'choice', options: ABSENCE_REASONS, required, width: 140 },
				{ key: 'startDate', header: 'Başlangıç tarihi', type: 'date', required, width: 140 },
				{ key: 'returnDate', header: 'Dönüş tarihi', type: 'date', width: 130 },
				net({ required: false }),
				{ key: 'wage', header: 'Dönüşteki temel ücret', type: 'money', width: 170, note: 'Dönüş tarihi varsa zorunludur.' }
			]
		},
		{
			key: 'absencePayments',
			name: 'Dönüşte diğer ödemeler',
			keys: ['personId', 'paymentTypeId'],
			defaultSort: 'personId',
			columns: [
				ref('personId', 'Sicil no', 'persons', { required }),
				{ key: 'personName', header: 'Ad soyad', type: 'info', width: 180 },
				ref('paymentTypeId', 'Yinelenen ödeme türü', 'recurringTypes', { required, width: 220 }),
				net(),
				{ key: 'amount', header: 'Tam tutar', type: 'money', required, width: 130 }
			]
		}
	]
};

// ------------------------------------------------------------------ Parametreler

export const RAISE_SCREEN: ScreenDef = {
	resource: 'butce.parametre.ucret_kurali',
	file: 'ucret-kurallari',
	title: 'Ücret kuralları',
	help: [
		'Yalnızca zam oranı ve beklendiği dönem girilir, tutar girilmez. Aynı yıl ikinci zam, zamlı tutarın üzerine eklenir.',
		'Görev bazlı oran o dönemde genel oranın yerine geçer, ikisi toplanmaz. Kullanılmayacaksa ikinci sekme boş kalır.',
		'Oran boşsa o grupta zam yoktur.'
	],
	sheets: [
		{
			key: 'general',
			name: 'Genel zam',
			keys: ['month'],
			defaultSort: 'month',
			columns: [
				{ key: 'month', header: 'Dönem', type: 'month', required, note: 'Zammın başladığı ay, aa.yyyy.' },
				{ key: 'recurring', header: 'Yinelenen ödeme zammı', type: 'rate', max: 10, width: 190 },
				{ key: 'extra', header: 'Ek ödeme zammı', type: 'rate', max: 10, width: 150 },
				{ key: 'people', header: 'Etkilenen kişi', type: 'info', width: 130 }
			]
		},
		{
			key: 'byJob',
			name: 'Görev bazlı zam',
			keys: ['month', 'jobId'],
			defaultSort: 'month',
			columns: [
				{ key: 'month', header: 'Dönem', type: 'month', required },
				ref('jobId', 'Görev', 'jobs', { required, width: 220 }),
				{ key: 'recurring', header: 'Yinelenen ödeme zammı', type: 'rate', max: 10, width: 190 },
				{ key: 'extra', header: 'Ek ödeme zammı', type: 'rate', max: 10, width: 150 },
				{ key: 'people', header: 'Etkilenen kişi', type: 'info', width: 130 }
			]
		}
	]
};

export const INFLATION_SCREEN: ScreenDef = {
	resource: 'butce.parametre.enflasyon',
	file: 'enflasyon-oranlari',
	title: 'Enflasyon oranları',
	help: [
		'Bütçe yılından sonraki 4 yılın tek girişi. Her oran bir önceki yılın aynı ayına uygulanır.',
		'Boş oran varken versiyon onaya gönderilemez. SGK tavanındaki artış beklentisi işveren payları satırına yazılır.'
	],
	sheets: [
		{
			key: 'inflation',
			name: 'Enflasyon',
			keys: ['budgetCodeId'],
			defaultSort: 'budgetCodeId',
			years: true,
			columns: [ref('budgetCodeId', 'Bütçe kodu', 'budgetCodes', { required }), { key: 'budgetName', header: 'Ad', type: 'info', width: 240 }]
		}
	]
};

// ------------------------------------------------------------------ Bütçe hesaplama

const SCOPE_NOTE = 'Bütün kapsam sütunlarından en az biri doldurulur.';
const scope = (person = true): Column[] => [
	...(person ? [ref('personId', 'Sicil no', 'persons', { width: 110, note: 'Tek kişi için. Diğer kapsam sütunlarıyla birlikte kullanılmaz.' })] : []),
	ref('companyId', 'Şirket', 'companies', { width: 140, note: SCOPE_NOTE }),
	ref('organizationId', 'Organizasyon', 'organizations', { width: 160 }),
	ref('costCenterId', 'Maliyet merkezi', 'costCenters', { width: 130 }),
	ref('classId', 'Personel sınıfı', 'classes', { width: 130 }),
	ref('jobId', 'Görev', 'jobs', { width: 150 }),
	ref('jobTypeId', 'Görev tipi', 'jobTypes', { width: 120 })
];
const LIST_NOTE = 'Birden çoksa noktalı virgülle ayrılır.';
const exclude: Column[] = [
	{ key: 'excludeJobTypes', header: 'Hariç görev tipleri', type: 'refs', ref: 'jobTypes', note: LIST_NOTE, width: 150 },
	{ key: 'excludeJobs', header: 'Hariç görevler', type: 'refs', ref: 'jobs', note: LIST_NOTE, width: 140 },
	{ key: 'excludePersons', header: 'Hariç siciller', type: 'refs', ref: 'persons', note: LIST_NOTE, width: 130 }
];
const include: Column = {
	key: 'includePersons',
	header: 'Adıyla dahil edilenler',
	type: 'refs',
	ref: 'persons',
	note: 'Kapalı görev tipinde olsa da pay alacak siciller.',
	width: 170
};
const startMonth: Column = { key: 'startMonth', header: 'Başlangıç ayı', type: 'month', required, width: 120, note: 'Örnek: 09.2027' };
const origin: Column = { key: 'origin', header: 'Durum', type: 'info', width: 140 };

const SCOPE_HELP = 'Kapsam: en az bir kapsam sütunu doldurulur. Birden çok sütun doluysa hepsine uyan kişiler alınır.';

export const RECURRING_SCREEN: ScreenDef = {
	resource: 'butce.hesap.yinelenen',
	file: 'yinelenen-odemeler',
	title: 'Yinelenen ödemeler',
	help: [
		'Her ay olan ödemeler: maaş, ikramiye, yol, yakacak ve kurumun ekledikleri. Yalnızca başlangıç ayı girilir, tutar hesaplamanın son ayına kadar her aya yazılır.',
		'Tutar zamsız girilir, zam ücret kurallarından eklenir. Aynı türden icmalden gelen tutar varsa girilen tutar onun yerine geçer.',
		'İcmalden gelen tutarlar kontrol bekler. Onaylayın, değiştirin veya silin; kontrol bekleyen varken versiyon onaya gönderilemez.',
		SCOPE_HELP
	],
	sheets: [
		{
			key: 'recurring',
			name: 'Yinelenen ödemeler',
			columns: [
				origin,
				ref('paymentTypeId', 'Ödeme türü', 'recurringTypes', { required, width: 170 }),
				startMonth,
				...scope(),
				{ key: 'personName', header: 'Ad soyad', type: 'info', width: 170 },
				...exclude,
				method(),
				net({ initial: false }),
				{ key: 'amount', header: 'Aylık tutar', type: 'money', required, width: 130 }
			]
		}
	]
};

export const MEAL_SCREEN: ScreenDef = {
	resource: 'butce.hesap.yemek_sigorta',
	file: 'yemek-ve-sigortalar',
	title: 'Yemek ve sigortalar',
	help: [
		'Tutar başlangıç ayından hesaplamanın son ayına kadar geçerlidir. Net girilir, brütü her ay hesaplanır.',
		'Yemekte günlük net tutar o ayın iş günüyle çarpılır; iş günleri bu ekrandaki takvimden gelir.',
		'Eş ve çocuk primi çalışanınkiyle toplanır, istisna sınırı bir kez uygulanır.',
		SCOPE_HELP
	],
	sheets: [
		{
			key: 'meals',
			name: 'Yemek',
			columns: [
				origin,
				startMonth,
				...scope(),
				{ key: 'personName', header: 'Ad soyad', type: 'info', width: 170 },
				...exclude,
				{ key: 'amount', header: 'Günlük net tutar', type: 'money', required, width: 150 }
			]
		},
		{
			key: 'workdays',
			name: 'İş günleri',
			keys: ['month'],
			defaultSort: 'month',
			columns: [
				{ key: 'month', header: 'Ay', type: 'month', required },
				{ key: 'days', header: 'İş günü', type: 'int', required, max: 31 },
				text('note', 'Not', { width: 360 })
			]
		},
		{
			key: 'insurances',
			name: 'Sigortalar',
			columns: [
				origin,
				ref('paymentTypeId', 'Sigorta', 'insuranceTypes', { required, width: 200 }),
				startMonth,
				...scope(),
				{ key: 'personName', header: 'Ad soyad', type: 'info', width: 170 },
				...exclude,
				method(),
				{ key: 'amount', header: 'Aylık net prim, çalışan', type: 'money', required, width: 180 },
				{ key: 'familyAmount', header: 'Aylık net prim, eş ve çocuk', type: 'money', width: 200 }
			]
		}
	]
};

export const OVERTIME_SCREEN: ScreenDef = {
	resource: 'butce.hesap.mesai',
	file: 'fazla-mesai',
	title: 'Fazla mesai',
	help: [
		'Tutar değil saat girilir. Ücret = brüt maaş ÷ 225 × saat × katsayı.',
		'Fazla mesaiye kapalı görev tipleri ve kısmi zamanlılar kendiliğinden hariçtir.',
		'"Kişi başı saat" herkese aynen verilir; "Toplam saat" kişilere bölünür. Elle bölmek için her kişiye sicilli bir satır açılır.',
		'Genel tatilde kısa çalışma da 7,5 saat girilir.',
		SCOPE_HELP
	],
	sheets: [
		{
			key: 'overtime',
			name: 'Fazla mesai',
			months: 'hours',
			columns: [
				{ key: 'overtimeType', header: 'Fazla mesai türü', type: 'choice', options: OVERTIME_TYPES, required, width: 140 },
				...scope(),
				...exclude,
				include,
				{
					key: 'hoursTotal',
					header: 'Saat şekli',
					type: 'bool',
					options: [
						{ value: 'true', label: 'Toplam saat' },
						{ value: 'false', label: 'Kişi başı saat' }
					],
					required,
					initial: true,
					width: 130
				},
				{
					key: 'weighted',
					header: 'Bölme',
					type: 'bool',
					options: [
						{ value: 'true', label: 'Ağırlıklı' },
						{ value: 'false', label: 'Eşit' }
					],
					initial: false,
					width: 100,
					note: 'Ağırlıklar "Ağırlıklar" sekmesindedir.'
				}
			]
		},
		{
			key: 'weights',
			name: 'Ağırlıklar',
			keys: ['jobId', 'personId'],
			columns: [
				ref('jobId', 'Görev', 'jobs', { width: 220, note: 'Görev veya sicil yazılır.' }),
				ref('personId', 'Sicil no', 'persons'),
				{ key: 'value', header: 'Katsayı', type: 'factor', required, max: 100, note: 'Listede olmayanın katsayısı 1’dir.' }
			]
		}
	]
};

export const BONUS_SCREEN: ScreenDef = {
	resource: 'butce.hesap.prim',
	file: 'prim',
	title: 'Prim',
	help: [
		'Tutarlar ilk hesaplama ayının zamsız değeridir, zam ücret kurallarından eklenir.',
		'Aylık prim ay sütunlarına yazılır. Yıllık prim "Yıl" ve "Yıllık tutar" sütunlarına yazılır ve 12 aya eşit bölünür.',
		'SGK tavanını aşan kısım izleyen en fazla iki aya kendiliğinden devreder.',
		SCOPE_HELP
	],
	sheets: [
		{
			key: 'bonus',
			name: 'Prim',
			months: 'money',
			columns: [
				...scope(),
				...exclude,
				method(),
				net({ initial: false }),
				{ key: 'annualYear', header: 'Yıl', type: 'int', max: 2100, width: 80 },
				{ key: 'annualAmount', header: 'Yıllık tutar', type: 'money', width: 130 }
			]
		}
	]
};

export const EXTRA_SCREEN: ScreenDef = {
	resource: 'butce.hesap.ek',
	file: 'ek-odemeler',
	title: 'Ek ödemeler',
	help: [
		'Her ay olmayan ödemeler: kıdem, ihbar, izin, yardımlar, muhtelif. Ödeneceği her ay ayrı girilir, boş aya ödeme yazılmaz.',
		'Tutar ilk hesaplama ayının zamsız değeridir; ödeme ayına kadarki zamlar ücret kurallarından eklenir.',
		'Kişisi belli olmayan ödemede kişi sayısı × kişi başı tutar, kapsama uyan kişilere eşit bölünür; raporda maliyet merkezi toplamı görünür.',
		SCOPE_HELP
	],
	sheets: [
		{
			key: 'extra',
			name: 'Ek ödemeler',
			months: 'money',
			columns: [ref('paymentTypeId', 'Ödeme türü', 'extraTypes', { required, width: 180 }), ...scope(), ...exclude, method(), net({ initial: false })]
		},
		{
			key: 'unassigned',
			name: 'Kişisi belli olmayanlar',
			columns: [
				ref('paymentTypeId', 'Ödeme türü', 'extraTypes', { required, width: 180 }),
				{ key: 'startMonth', header: 'Ay', type: 'month', required },
				...scope(false),
				{ key: 'people', header: 'Kişi sayısı', type: 'int', required, max: 100_000 },
				{ key: 'amount', header: 'Kişi başı tutar', type: 'money', required, width: 140 },
				net({ initial: false })
			]
		}
	]
};

/** Tanımdan üretilen bütün ekranlar; anahtar yetki kaynağıdır */
export const SCREENS: Record<string, ScreenDef> = Object.fromEntries(
	[
		...Object.values(DEFINITION_SCREENS),
		CODES_SCREEN,
		LEGAL_SCREEN,
		PERSON_SCREEN,
		ABSENCE_SCREEN,
		RAISE_SCREEN,
		INFLATION_SCREEN,
		RECURRING_SCREEN,
		MEAL_SCREEN,
		OVERTIME_SCREEN,
		BONUS_SCREEN,
		EXTRA_SCREEN
	].map((s) => [s.resource, s])
);

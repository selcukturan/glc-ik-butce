import type { Row } from '../sheets/types.js';

/** İlk kurulumda yüklenen hazır tanımlar. Kurum hepsini değiştirebilir. Ekran kaynağı → sayfa → satırlar. */
export type StarterKey = 'general' | 'production';
export type StarterSheets = [screen: string, sheets: Record<string, Row[]>][];

const names = (...list: string[]): Row[] => list.map((name) => ({ name }));
const T = 'Tabi';
const I = 'İstisna';
const S = 'Sınıra kadar istisna';
const D = 'Sınıra kadar indirim';

// ad, grup, SGK, gelir vergisi, damga vergisi, eksik günde azalır mı, devreder mi, kapalı görev tipleri, bütçe kodu
const PAYMENTS: [string, 'Yinelenen' | 'Ek', string, string, string, boolean, boolean, string | null, string][] = [
	['Temel ücret', 'Yinelenen', T, T, T, true, false, null, '101'],
	['İkramiye', 'Yinelenen', T, T, T, true, true, null, '103'],
	['Yemek', 'Yinelenen', S, S, S, true, false, null, '105'],
	['Yol (nakit)', 'Yinelenen', T, T, T, true, false, null, '105'],
	['Yakacak', 'Yinelenen', T, T, T, true, false, null, '105'],
	['Kira yardımı', 'Yinelenen', T, T, T, true, false, null, '105'],
	['Görev tazminatı', 'Yinelenen', T, T, T, true, false, null, '105'],
	['Çocuk yardımı', 'Yinelenen', S, S, T, false, false, null, '105'],
	['Kreş yardımı', 'Yinelenen', T, S, T, false, false, null, '105'],
	['Özel sağlık sigortası', 'Yinelenen', S, D, T, false, false, null, '105'],
	['Bireysel emeklilik işveren payı', 'Yinelenen', S, T, T, false, false, null, '105'],
	['Hayat ve ferdi kaza sigortası', 'Yinelenen', T, D, T, false, false, null, '105'],
	['Fazla mesai', 'Ek', T, T, T, false, false, 'Yönetici; Stajyer', '102'],
	['Prim', 'Ek', T, T, T, false, true, 'Stajyer', '104'],
	['Yıllık izin ücreti', 'Ek', T, T, T, false, false, null, '101'],
	['Bayram ve izin harçlığı', 'Ek', T, T, T, false, false, null, '105'],
	['Askerlik yardımı', 'Ek', T, T, T, false, false, null, '105'],
	['Öğrenim yardımı', 'Ek', T, T, T, false, false, null, '105'],
	['Evlenme ve doğum yardımı', 'Ek', I, S, T, false, false, null, '105'],
	['Ölüm yardımı', 'Ek', I, I, T, false, false, null, '105'],
	['Kıdem tazminatı', 'Ek', I, S, T, false, false, null, '106'],
	['İhbar tazminatı', 'Ek', I, T, T, false, false, null, '106'],
	['Muhtelif ödeme', 'Ek', T, T, T, false, false, null, '105']
];

export function starterSheets(key: StarterKey): StarterSheets {
	const production = key === 'production';
	const wages = ['101', '102', '103', '104'];
	return [
		['butce.tanim.gorev_tipi', { jobTypes: names('Yönetici', 'Uzman', ...(production ? ['Operatör'] : []), 'Destek', 'Stajyer') }],
		['butce.tanim.personel_sinifi', { classes: names('Genel müdürlük', 'Saha', ...(production ? ['Üretim'] : [])) }],
		[
			'butce.tanim.calisma_sekli',
			{
				workTypes: [
					{ name: 'Tam zamanlı', bulkOvertime: true },
					{ name: 'Kısmi zamanlı', bulkOvertime: false },
					{ name: 'Emekli', bulkOvertime: true },
					{ name: 'Stajyer', bulkOvertime: false }
				]
			}
		],
		['butce.tanim.sozlesme_turu', { contractTypes: names('Belirsiz süreli', 'Belirli süreli') }],
		[
			'butce.tanim.odeme_turu',
			{
				paymentTypes: PAYMENTS.map(([name, group, sgk, tax, stamp, prorated, carries, closedJobTypes]) => ({
					name,
					group,
					sgk,
					tax,
					stamp,
					prorated,
					carries,
					closedJobTypes
				}))
			}
		],
		[
			'butce.yonetim.kod',
			{
				accountCodes: [
					...(production ? [{ code: '720.01', name: 'Üretim personeli ücretleri' }] : []),
					{ code: '770.01', name: 'Personel ücretleri' },
					{ code: '770.02', name: 'İşveren payları' }
				],
				budgetCodes: [
					['101', 'Maaş'],
					['102', 'Fazla mesai'],
					['103', 'İkramiye'],
					['104', 'Prim'],
					['105', 'Sosyal yardımlar'],
					['106', 'Tazminatlar'],
					['201', 'İşveren payları'],
					['202', 'SGK teşvikleri']
				].map(([code, name]) => ({ code, name })),
				mappings: [
					...PAYMENTS.map((p): Row => ({ item: p[0], accountCodeId: '770.01', budgetCodeId: p[8] })),
					...(production
						? PAYMENTS.filter((p) => wages.includes(p[8])).map((p): Row => ({ item: p[0], classId: 'Üretim', accountCodeId: '720.01', budgetCodeId: p[8] }))
						: []),
					{ item: 'İşveren SGK payı', accountCodeId: '770.02', budgetCodeId: '201' },
					{ item: 'İşveren işsizlik payı', accountCodeId: '770.02', budgetCodeId: '201' },
					{ item: 'SGK teşviki', accountCodeId: '770.02', budgetCodeId: '202' }
				]
			}
		]
	];
}

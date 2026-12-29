import type { Row } from '../sheets/types.js';
import type { StarterSheets } from './sets.js';

/**
 * Uydurma örnek veri: iki şirket, 60 kişi ve bir bütçe döneminin bütün girdileri. Adlar ve tutarlar üretilmiştir, hiçbir
 * gerçek kişiyle ilgisi yoktur. Üretim şirketi başlangıç setindeki tanımları kullanır. `tag` testlerin kendi kaydını ayırır.
 */
export const SAMPLE_PERIOD = { name: 'Örnek 2028 bütçesi', lastPayrollMonth: 202708, firstMonth: 202709, lastMonth: 202812 };

const FIRST = [
	'Ada',
	'Bora',
	'Ceren',
	'Deniz',
	'Ekin',
	'Fırat',
	'Güneş',
	'Ilgaz',
	'İnci',
	'Kaya',
	'Lale',
	'Mavi',
	'Nehir',
	'Özgür',
	'Pınar',
	'Rüzgar',
	'Su',
	'Toprak',
	'Umut',
	'Yağmur'
];
const LAST = ['Örnekoğlu', 'Denemeci', 'Taslak', 'Uydurma', 'Şablon', 'Numune'];
const FOOD = 'Örnek Gıda A.Ş.';
const FREIGHT = 'Örnek Lojistik A.Ş.';

// görev, görev tipi, sınıf, maliyet merkezi, organizasyon, brüt ücret
const FOOD_JOBS = [
	['Fabrika müdürü', 'Yönetici', 'Üretim', '1100', 'Üretim', 260_000],
	['Üretim operatörü', 'Operatör', 'Üretim', '1100', 'Üretim', 58_000],
	['Paketleme operatörü', 'Operatör', 'Üretim', '1200', 'Üretim', 52_000],
	['Kalite uzmanı', 'Uzman', 'Üretim', '1200', 'Üretim', 92_000],
	['Muhasebe uzmanı', 'Uzman', 'Genel müdürlük', '1900', 'Genel müdürlük', 88_000]
] as const;
const FREIGHT_JOBS = [
	['Operasyon müdürü', 'Yönetici', 'Genel müdürlük', '2900', 'Operasyon', 210_000],
	['Şoför', 'Operatör', 'Saha', '2100', 'Operasyon', 62_000],
	['Depo görevlisi', 'Destek', 'Saha', '2200', 'Operasyon', 49_000]
] as const;

const months = (value: (month: number, index: number) => number | null): Row =>
	Object.fromEntries(
		Array.from({ length: 16 }, (_, i) => {
			const m = i < 4 ? 202709 + i : 202801 + i - 4;
			return [`m${m}`, value(m, i)];
		}).filter(([, v]) => v !== null)
	);

export function sampleDefinitions(tag = ''): StarterSheets {
	const food = FOOD + tag;
	const freight = FREIGHT + tag;
	return [
		[
			'butce.tanim.sirket',
			{
				companies: [
					{ name: food, treasuryIncentive: true, manufacturing: 'İmalat', code: `10${tag}`, active: true },
					{ name: freight, treasuryIncentive: true, manufacturing: 'İmalat dışı', code: `20${tag}`, active: true }
				]
			}
		],
		[
			'butce.tanim.organizasyon',
			{
				organizations: [
					{ companyId: food, name: 'Üretim' },
					{ companyId: food, name: 'Genel müdürlük' },
					{ companyId: freight, name: 'Operasyon' }
				]
			}
		],
		[
			'butce.tanim.maliyet_merkezi',
			{
				costCenters: [
					{ companyId: food, code: '1100', name: 'Üretim hattı' },
					{ companyId: food, code: '1200', name: 'Paketleme' },
					{ companyId: food, code: '1900', name: 'Genel yönetim' },
					{ companyId: freight, code: '2100', name: 'Taşıma' },
					{ companyId: freight, code: '2200', name: 'Depo' },
					{ companyId: freight, code: '2900', name: 'Yönetim' }
				]
			}
		],
		['butce.tanim.gorev', { jobs: [...FOOD_JOBS, ...FREIGHT_JOBS].map(([name, type]) => ({ name: name + tag, jobTypeId: type })) }]
	];
}

export function sampleInputs(tag = ''): StarterSheets {
	const food = FOOD + tag;
	const freight = FREIGHT + tag;
	const people: Row[] = [];
	const wages: Row[] = [];
	for (let i = 0; i < 60; i++) {
		const inFood = i < 40;
		const jobs = inFood ? FOOD_JOBS : FREIGHT_JOBS;
		// İlk kişi müdür, kalanı diğer görevlere sırayla
		const [job, , className, center, organization, wage] = jobs[i === 0 || i === 40 ? 0 : 1 + (i % (jobs.length - 1))];
		const code = String(i + 1).padStart(5, '0');
		const split = i === 4;
		people.push({
			companyId: inFood ? food : freight,
			code,
			name: `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / FIRST.length) + (i % 3)]}`,
			hireDate: `${2015 + (i % 12)}-${String(1 + (i % 9)).padStart(2, '0')}-15`,
			organizationId: organization,
			costCenter1Id: center,
			rate1: split ? 0.6 : 1,
			...(split ? { costCenter2Id: '1900', rate2: 0.4 } : {}),
			jobId: job + tag,
			classId: className,
			workTypeId: i % 23 === 7 ? 'Emekli' : 'Tam zamanlı',
			contractTypeId: 'Belirsiz süreli',
			weeklyHours: 45
		});
		wages.push({ paymentTypeId: 'Temel ücret', startMonth: '09.2027', personId: code, method: 'Kişi bazında', net: 'Brüt', amount: wage + (i % 7) * 1_500 });
	}
	const both = (row: Row): Row[] => [food, freight].map((companyId) => ({ companyId, ...row }));
	const workdays = [22, 20, 21, 23, 20, 20, 20, 19, 20, 22, 21, 22, 21, 20, 22, 21];
	return [
		[
			'butce.veri.personel',
			{
				persons: people,
				hires: [
					{
						companyId: food,
						people: 3,
						hireDate: '2028-03-01',
						organizationId: 'Üretim',
						costCenter1Id: '1100',
						jobId: `Üretim operatörü${tag}`,
						classId: 'Üretim',
						workTypeId: 'Tam zamanlı',
						contractTypeId: 'Belirsiz süreli',
						weeklyHours: 45,
						net: 'Brüt',
						wage: 58_000
					}
				]
			}
		],
		['butce.veri.personel', { exits: [{ personId: '00012', exitDate: '2028-06-15', exitReason: 'Emeklilik' }] }],
		['butce.veri.disi', { absences: [{ personId: '00020', reason: 'Ücretsiz izin', startDate: '2027-07-01', returnDate: '2028-02-01', net: 'Brüt', wage: 64_000 }] }],
		[
			'butce.parametre.ucret_kurali',
			{
				general: [
					{ month: '01.2028', recurring: 0.25, extra: 0.25 },
					{ month: '07.2028', recurring: 0.1, extra: 0.1 }
				]
			}
		],
		['butce.parametre.yasal', { estimates: [{ year: 2028, rate: 0.25 }] }],
		[
			'butce.parametre.enflasyon',
			{
				inflation: ['101', '102', '103', '104', '105', '106', '201', '202'].map((budgetCodeId) => ({ budgetCodeId, y2029: 0.2, y2030: 0.18, y2031: 0.15, y2032: 0.15 }))
			}
		],
		[
			'butce.hesap.yinelenen',
			{
				recurring: [
					...wages,
					...both({ paymentTypeId: 'Yol (nakit)', startMonth: '09.2027', method: 'Birim maliyet', net: 'Brüt', amount: 4_000, excludeJobTypes: 'Yönetici' }),
					{ paymentTypeId: 'İkramiye', startMonth: '09.2027', companyId: food, method: 'Birim maliyet', net: 'Brüt', amount: 9_000 },
					{ paymentTypeId: 'Kira yardımı', startMonth: '01.2028', personId: '00001', method: 'Kişi bazında', net: 'Net', amount: 20_000 }
				]
			}
		],
		[
			'butce.hesap.yemek_sigorta',
			{
				meals: both({ startMonth: '09.2027', amount: 300 }),
				workdays: workdays.map((days, i) => ({ month: i < 4 ? `${String(9 + i).padStart(2, '0')}.2027` : `${String(i - 3).padStart(2, '0')}.2028`, days })),
				insurances: [
					{ paymentTypeId: 'Özel sağlık sigortası', startMonth: '01.2028', companyId: food, classId: 'Genel müdürlük', method: 'Birim maliyet', amount: 3_000 }
				]
			}
		],
		[
			'butce.hesap.mesai',
			{
				overtime: [
					{ overtimeType: 'Hafta içi', companyId: food, classId: 'Üretim', hoursTotal: 'Toplam saat', weighted: 'Eşit', ...months(() => 320) },
					{
						overtimeType: 'Genel tatil',
						companyId: freight,
						jobId: `Şoför${tag}`,
						hoursTotal: 'Kişi başı saat',
						weighted: 'Eşit',
						...months((m) => (m % 100 === 10 ? 7.5 : null))
					}
				]
			}
		],
		['butce.hesap.prim', { bonus: both({ jobTypeId: 'Yönetici', method: 'Kişi bazında', net: 'Brüt', ...months((m) => (m === 202803 ? 400_000 : null)) }) }],
		[
			'butce.hesap.ek',
			{
				extra: both({ paymentTypeId: 'Bayram ve izin harçlığı', method: 'Birim maliyet', net: 'Net', ...months((m) => (m === 202802 || m === 202805 ? 5_000 : null)) }),
				unassigned: [{ paymentTypeId: 'Kıdem tazminatı', startMonth: '09.2028', companyId: food, people: 2, amount: 180_000, net: 'Brüt' }]
			}
		]
	];
}

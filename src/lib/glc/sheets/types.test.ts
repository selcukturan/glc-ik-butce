import { describe, expect, it } from 'vitest';
import { columnsOf, formatCell, parseCell, parseMonth, toNumber, type Column } from './types.js';

const col = (type: Column['type'], o: Partial<Column> = {}): Column => ({ key: 'x', header: 'X', type, ...o });
const value = (c: Column, v: string | number | boolean | null) => {
	const r = parseCell(c, v);
	return 'value' in r ? r.value : r.error;
};

describe('hücre okuma', () => {
	it('Türkçe ve İngilizce sayı yazımı', () => {
		expect(['1.234,56', '1234.56', '1.234', '12.5', '%30', '30 %', '1.234.567 TL'].map((v) => toNumber(v))).toEqual([1234.56, 1234.56, 1234, 12.5, 0.3, 0.3, 1234567]);
		expect(['abc', '1,2,3', '', '1e5'].map((v) => toNumber(v))).toEqual([null, null, null, null]);
	});
	it('metin sayıda ondalık ayırıcı yanlış okunmaz', () => {
		expect(['50,000.00', '1,500,000.00', '1.500.000,00', '0.125', '0,125'].map((v) => toNumber(v))).toEqual([50_000, 1_500_000, 1_500_000, 0.125, 0.125]);
		expect(value(col('money'), '50,000.00')).toBe(5_000_000);
		expect(value(col('money'), '50.000')).toBe(5_000_000);
		expect(value(col('money'), '50,5')).toBe(5_050);
		// 50 mi 50.000 mi belli değil; bozuk gruplama da tahmin edilmez
		for (const v of ['50,000', '1,23.45', '1.23,45', '1.234.56']) expect(value(col('money'), v), v).toBe('Sayı okunamadı.');
		for (const type of ['rate', 'factor'] as const)
			expect(['0.125', '0,125', '1.250', '1,250'].map((v) => value(col(type), v))).toEqual([125_000, 125_000, 1_250_000, 1_250_000]);
		expect(['%12.500', '%12,5'].map((v) => value(col('rate'), v))).toEqual([125_000, 125_000]);
	});
	it('tutar kuruşa, oran milyonda bire çevrilir ve geri döner', () => {
		expect(value(col('money'), 26_454.78)).toBe(2_645_478);
		expect(value(col('money'), 1.005)).toBe('Ondalık basamak sayısı çok fazla.');
		expect(value(col('rate'), 0.00759)).toBe(7_590);
		expect(value(col('rate', { max: 1 }), 30)).toBe('En çok {max} olabilir.');
		expect(value(col('money'), -5)).toBe('Eksi değer yazılamaz.');
		expect(formatCell(col('money'), 2_645_478)).toBe(26_454.78);
		expect(formatCell(col('rate'), 217_500)).toBe(0.2175);
	});
	it('tarih ve ay', () => {
		expect(value(col('date'), '07.08.2027')).toBe('2027-08-07');
		expect(value(col('date'), '2027-08-07T00:00:00')).toBe('2027-08-07');
		expect(value(col('date'), '31.02.2027')).toBe('Böyle bir tarih yok.');
		expect(['09.2027', '9.2027', '2027-09-01', '13.2027'].map(parseMonth)).toEqual([202709, 202709, 202709, null]);
		expect(value(col('month'), 9.2027)).toBe(202709); // Excel 09.2027'yi sayı saklarsa
	});
	it('evet-hayır, seçenek ve boş', () => {
		const net = col('bool', {
			options: [
				{ value: 'true', label: 'Net' },
				{ value: 'false', label: 'Brüt' }
			]
		});
		expect([value(net, 'BRÜT'), value(net, 'net'), value(col('bool'), 'hayır'), value(net, null)]).toEqual([false, true, false, null]);
		const c = col('choice', { options: [{ value: 'a', label: 'İstisna' }] });
		expect([value(c, 'istisna'), value(c, 'yok')]).toEqual(['a', 'Listede yok: {value}']);
	});
	it('ay ve yıl kolonları dönemden üretilir', () => {
		const period = { firstMonth: 202709, lastMonth: 202812 };
		const months = columnsOf({ key: 's', name: 'S', columns: [], months: 'money' }, period);
		expect([months.length, months[0].header, months.at(-1)!.header]).toEqual([16, '09.2027', '12.2028']);
		expect(columnsOf({ key: 's', name: 'S', columns: [], years: true }, period).map((c) => c.header)).toEqual(['2029', '2030', '2031', '2032']);
	});
});

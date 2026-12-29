import { describe, expect, it } from 'vitest';
import { paidAmount } from './payroll.js';

describe('icmalde ödenen tutar', () => {
	const wage = { id: 1, kind: 'wage' };
	it('net ücretlide brüt karşılık, o boşsa net tutar kullanılır', () => {
		const paid = { 'paid:1': 6_000_000, wageIsNet: 1 };
		expect(paidAmount({ ...paid, wageGross: 8_000_000 }, wage)).toEqual({ amount: 8_000_000, net: false });
		expect(paidAmount(paid, wage)).toEqual({ amount: 6_000_000, net: true });
	});
	it('brüt ücret ve diğer ödemeler brüttür', () => {
		expect(paidAmount({ 'paid:1': 6_000_000 }, wage)).toEqual({ amount: 6_000_000, net: false });
		expect(paidAmount({ 'paid:2': 100_000, wageIsNet: 1 }, { id: 2, kind: 'other' })).toEqual({ amount: 100_000, net: false });
		expect(paidAmount({ wageIsNet: 1 }, { id: 2, kind: 'other' })).toEqual({ amount: 0, net: false });
	});
});

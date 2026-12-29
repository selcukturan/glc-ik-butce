import { describe, expect, it } from 'vitest';
import { buildTree, compareRows, type AmountRow } from './tree.js';

const row = (account: string, budget: string, costCenter: string, ...amounts: number[]): AmountRow => ({
	company: 'A',
	costCenter,
	account,
	budget,
	item: budget,
	amounts
});
const rows = [row('770.02', '201', '1100', 5, 5), row('770.01', '102', '1100', 1, 2), row('770.01', '101', '2100', 10, 20), row('770.01', '101', '1100', 100, 200)];

describe('özet rapor', () => {
	it('kapalı gruplar yalnızca ara toplamıyla görünür, adlar sayı sırasıyla dizilir', () => {
		const tree = buildTree(rows, ['account', 'budget', 'costCenter'], () => false);
		expect(tree.map((r) => [r.label, r.amounts, r.total])).toEqual([
			['770.01', [111, 222], 333],
			['770.02', [5, 5], 10]
		]);
	});
	it('açılan grubun altı görünür, son düzey açılmaz', () => {
		const tree = buildTree(rows, ['account', 'budget'], (id) => id === '/770.01');
		expect(tree.map((r) => [r.depth, r.label, r.total, r.hasChildren])).toEqual([
			[0, '770.01', 333, true],
			[1, '101', 330, false],
			[1, '102', 3, false],
			[0, '770.02', 10, true]
		]);
	});
	it('karşılaştırma: yalnızca birinde olan satır da farka girer', () => {
		const diff = compareRows([row('770.01', '101', '1100', 100, 50)], [row('770.01', '101', '1100', 200, 0), row('770.01', '104', '1100', 7, 0)]);
		expect(diff.map((r) => r.amounts)).toEqual([
			[150, 200, 50],
			[0, 7, 7]
		]);
	});
});

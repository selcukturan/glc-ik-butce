// Özet raporun gruplaması: satırlar seçilen sırayla iç içe gruplanır, her grubun ara toplamı vardır.

export type Dimension = 'company' | 'costCenter' | 'account' | 'budget' | 'item';
export type Labels = Record<Dimension, string>;
export type AmountRow = Labels & { amounts: number[] };

export interface TreeRow {
	/** Açma-kapama ve tablo kimliği: üst grupların adlarıyla */
	id: string;
	depth: number;
	label: string;
	dimension: Dimension;
	hasChildren: boolean;
	open: boolean;
	amounts: number[];
	total: number;
}

export const DIMENSIONS: Record<Dimension, string> = {
	company: 'Şirket',
	costCenter: 'Maliyet merkezi',
	account: 'Muhasebe kodu',
	budget: 'Bütçe kodu',
	item: 'Ödeme türü'
};

/** Hazır gruplamalar; ilk düzey raporun ana kırılımıdır */
export const GROUPINGS: Dimension[][] = [
	['account', 'budget', 'costCenter', 'item'],
	['costCenter', 'account', 'budget', 'item'],
	['company', 'costCenter', 'account', 'budget', 'item'],
	['budget', 'item', 'costCenter']
];

export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
export const addTo = (target: number[], values: number[]) => values.forEach((v, i) => (target[i] += v));

interface Node {
	rows: AmountRow[];
	amounts: number[];
}

/** Görünen satırlar: yalnızca açık grupların altı üretilir */
export function buildTree(rows: AmountRow[], dimensions: Dimension[], isOpen: (id: string, depth: number) => boolean, noLabel = '—'): TreeRow[] {
	const out: TreeRow[] = [];
	const compare = new Intl.Collator('tr', { numeric: true }).compare;
	const walk = (list: AmountRow[], depth: number, parent: string) => {
		const dimension = dimensions[depth];
		const nodes = new Map<string, Node>();
		for (const r of list) {
			let node = nodes.get(r[dimension]);
			if (!node) nodes.set(r[dimension], (node = { rows: [], amounts: r.amounts.map(() => 0) }));
			node.rows.push(r);
			addTo(node.amounts, r.amounts);
		}
		for (const [label, node] of [...nodes].sort(([a], [b]) => compare(a, b))) {
			const id = `${parent}/${label}`;
			const hasChildren = depth < dimensions.length - 1;
			const open = hasChildren && isOpen(id, depth);
			out.push({ id, depth, label: label || noLabel, dimension, hasChildren, open, amounts: node.amounts, total: sum(node.amounts) });
			if (open) walk(node.rows, depth + 1, id);
		}
	};
	walk(rows, 0, '');
	return out;
}

/** İki versiyonun satırlarını yan yana getirir: [birinci, ikinci, fark] */
export function compareRows(a: AmountRow[], b: AmountRow[]): AmountRow[] {
	const out = new Map<string, AmountRow>();
	const put = (rows: AmountRow[], at: 0 | 1) => {
		for (const { amounts, ...labels } of rows) {
			const key = [labels.company, labels.costCenter, labels.account, labels.budget, labels.item].join('\u0000');
			let row = out.get(key);
			if (!row) out.set(key, (row = { ...labels, amounts: [0, 0, 0] }));
			const total = sum(amounts);
			row.amounts[at] += total;
			row.amounts[2] += at === 0 ? -total : total;
		}
	};
	put(a, 0);
	put(b, 1);
	return [...out.values()];
}

<script lang="ts">
	import { t } from '#lib/app/localization/index.js';
	import * as dt from '#lib/components/ui/datatable/index.js';
	import { Icon } from '#lib/components/icons/index.js';
	import DemoPage from '../DemoPage.svelte';

	// Yerel veri: satırlar sunucudan değil sayfanın $state'inden (dt.createLocalList). Sıralama tarayıcıda; ekleme, silme ve hücre
	// düzenleme doğrudan diziyi değiştirir, tablo kendiliğinden güncellenir. Sayfa yenilenince veri başlangıç hâline döner.
	type Item = { id: number; name: string; quantity: number | null; price: number | null; in_stock: boolean };

	const NAMES = ['Çanta', 'Defter', 'Kalem', 'Şemsiye', 'İplik', 'Ütü', 'Bardak', 'Zarf'];
	let rows = $state<Item[]>(
		Array.from({ length: 200 }, (_, i) => ({
			id: i + 1,
			name: `${NAMES[i % NAMES.length]} ${i + 1}`,
			quantity: (i * 7) % 50,
			price: ((i * 37) % 200) + 0.5,
			in_stock: i % 3 !== 0
		}))
	);
	let nextId = 201;

	const list = dt.createLocalList(() => rows, { sort: '-price' });

	const columns: dt.Column<Item>[] = [
		{ field: '_actions', type: 'actions', label: 'dt_actions' },
		{ field: 'id', label: 'dt_id', type: 'number', width: '80px' },
		{ field: 'name', label: 'dt_demo_local_name', width: '200px', editable: true },
		{ field: 'quantity', label: 'dt_demo_local_quantity', type: 'number', editable: true },
		{ field: 'price', label: 'dt_demo_local_price', type: 'number', editable: true },
		{ field: 'in_stock', label: 'dt_demo_local_in_stock', type: 'bool', editable: true }
	];

	const add = () => rows.push({ id: nextId++, name: t('dt_demo_local_new'), quantity: null, price: null, in_stock: true });
	const remove = (id: number) => (rows = rows.filter((row) => row.id !== id));
</script>

<DemoPage description="dt_demo_local_desc">
	<dt.DataTable
		{list}
		{columns}
		footers={[{ quantity: 'sum()', price: 'avg(2)' }]}
		persist="dt-demo-local"
		onCellEdit={({ row, field, value }) => void Object.assign(row, { [field]: value })}
	>
		{#snippet actions(row)}
			<dt.ActionButton label={t('delete')} icon="delete" class="text-danger-text!" onclick={() => remove(row.id)} />
		{/snippet}
	</dt.DataTable>
	{#snippet info()}
		<button type="button" class="slc-btn-outline h-9 px-3" onclick={add}><Icon name="plus" size={16} />{t('dt_demo_local_add')}</button>
		<span>{t('dt_demo_local_count', { count: rows.length })}</span>
		<code>{list.sort ? t('dt_demo_sort', { sort: list.sort }) : t('dt_demo_sort_none')}</code>
	{/snippet}
</DemoPage>

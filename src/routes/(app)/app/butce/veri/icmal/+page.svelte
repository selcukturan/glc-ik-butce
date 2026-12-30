<script lang="ts">
	import { can } from '#lib/app/acl/access.js';
	import { t } from '#lib/app/localization/index.js';
	import { Icon } from '#lib/components/icons/index.js';
	import { DrawerFormContent, Page, TabTitle } from '#lib/components/templates/index.js';
	import { confirm } from '#lib/components/ui/confirm/index.js';
	import * as dt from '#lib/components/ui/datatable/index.js';
	import { createHashDrawer, Drawer } from '#lib/components/ui/drawer/index.js';
	import * as input from '#lib/components/ui/inputs/index.js';
	import { createToaster, Toasts } from '#lib/components/ui/toast/index.js';
	import { getMyAccess } from '#lib/remotes/acl.remote.js';
	import { downloadXlsx } from '#lib/utils/xlsx-download.js';
	import { Work } from '#lib/glc/actions.svelte.js';
	import PayrollUpload from '#lib/glc/components/PayrollUpload.svelte';
	import VersionBar from '#lib/glc/components/VersionBar.svelte';
	import { errorText, kurus, lira, money } from '#lib/glc/format.js';
	import { g } from '#lib/glc/i18n/index.js';
	import { getPayroll, logPayroll, removePayroll } from '#lib/glc/remotes/payroll.remote.js';
	import { COMPARED } from '#lib/glc/sheets/payroll.js';
	import { fold, monthLabel } from '#lib/glc/sheets/types.js';
	import { screenSheets, writeWorkbook, type OutSheet } from '#lib/glc/sheets/workbook.js';

	const RESOURCE = 'butce.veri.icmal';
	const PERSONS = 'butce.veri.personel';
	const toaster = createToaster({ name: 'payroll-toaster' });
	const work = new Work(toaster);
	const drawer = createHashDrawer();
	const query = getPayroll();
	const data = $derived(query.current);
	let upload = $state<ReturnType<typeof PayrollUpload>>();
	let search = $state('');
	let onlyDiff = $state(false);

	// Listede farkı gösterilen sütunlar; hepsi satırın ayrıntısındadır
	const LISTED = ['sgkBase', 'tax', 'stamp', 'netPaid', 'cost'];
	const comparedIn = $derived(COMPARED.filter((c) => LISTED.includes(c.key)));
	type Item = NonNullable<typeof data>['rows'][number];
	/** İcmalde boş bırakılan ya da hesaplanamayan sütunun farkı yoktur */
	const diffOf = (r: Item, key: string) => (r.check?.[key] === undefined || r.payroll[key] === undefined ? null : r.check[key] - r.payroll[key]);
	const inLira = (n: number | null | undefined) => (n == null ? null : lira(n));
	const differs = (r: Item) => COMPARED.some((c) => diffOf(r, c.key));

	type TableRow = { id: string; code: string; name: string; status: string } & Record<string, unknown>;
	const rows = $derived.by((): TableRow[] => {
		const q = fold(search);
		return (data?.rows ?? [])
			.filter((r) => (!q || fold(`${r.code} ${r.name}`).includes(q)) && (!onlyDiff || differs(r)))
			.map((r) => ({
				id: String(r.id),
				code: r.code,
				name: r.name,
				status: g(!r.check ? 'Hesaba girmez' : differs(r) ? 'Fark var' : 'Tutuyor'),
				paidDays: r.payroll.paidDays ?? 0,
				gross: inLira(r.payroll.gross),
				...Object.fromEntries(LISTED.map((k) => [k, inLira(diffOf(r, k))]))
			}));
	});
	const list = dt.createLocalList(() => rows, { sort: 'code' });
	const byId = $derived(new Map((data?.rows ?? []).map((r) => [String(r.id), r])));
	const different = $derived((data?.rows ?? []).filter(differs).length);
	const columns = $derived.by((): dt.Column<TableRow>[] => [
		{ field: 'code', label: g('Sicil no'), type: 'text', width: '110px' },
		{ field: 'name', label: g('Ad soyad'), type: 'text', width: '200px' },
		{ field: 'status', label: g('Karşılaştırma'), type: 'text', width: '140px' },
		{ field: 'paidDays', label: g('Ödenen SGK günü'), type: 'number', width: '140px' },
		{ field: 'gross', label: g('Brüt toplam'), type: 'number', width: '150px' },
		...comparedIn.map((c): dt.Column<TableRow> => ({ field: c.key, label: g('Fark: {name}', { name: g(c.header) }), type: 'number', width: '200px' }))
	]);
	/** Ayrıntıda dosyadaki sıra korunur; kişi bilgisi personel ekranındadır */
	const payrollFields = $derived((data?.screen.sheets[0].columns ?? []).filter((c) => c.type === 'money' || c.key === 'expectedDays' || c.key === 'paidDays'));

	const template = () =>
		work.run(async () => downloadXlsx(await writeWorkbook(screenSheets(data!.screen, null, data!.options, null)), `${data!.screen.file}-sablon.xlsx`));
	const exportAll = () =>
		work.run(async () => {
			await logPayroll({ versionId: data!.version!.id, rows: data!.rows.length });
			const sheet: OutSheet = {
				name: 'Karşılaştırma',
				columns: [
					{ header: 'Sicil no' },
					{ header: 'Ad soyad', width: 24 },
					...COMPARED.flatMap((c) =>
						['icmal', 'uygulama', 'fark'].map((x) => ({
							header: `${c.header}, ${x}`,
							style: 'money' as const,
							width: 18
						}))
					)
				],
				rows: data!.rows.map((r) => [
					r.code,
					r.name,
					...COMPARED.flatMap((c) => [r.payroll[c.key], r.check?.[c.key], diffOf(r, c.key)].map((x) => (x === undefined || x === null ? null : x / 100)))
				])
			};
			downloadXlsx(await writeWorkbook([sheet]), 'bordro-icmali-karsilastirma.xlsx');
		});
	const remove = async () => {
		if (
			await confirm({
				message: g('İcmal tutarları ve ondan gelen ödemeler silinsin mi? Kişiler kalır; onayladığınız icmal ödemeleri de silinir.'),
				yes: t('delete'),
				no: t('close'),
				danger: true
			})
		)
			await work.run(() => removePayroll(data!.version!.id), g('Silindi'));
	};

	await getMyAccess();
	const access = $derived(getMyAccess().current?.access ?? {});
	const editable = $derived(Boolean(data?.version) && Boolean(data?.editable));
	// İcmal personel listesine de yazar
	const uploads = $derived(can(access, RESOURCE, 'create') && can(access, PERSONS, 'create') && can(access, PERSONS, 'update'));
</script>

{#snippet tool(label: string, icon: 'download' | 'file' | 'delete', onclick: () => void, danger = false)}
	<button type="button" class={['slc-btn-outline h-9 px-3', danger && 'text-danger-text!']} {onclick} disabled={work.busy}><Icon name={icon} size={16} />{label}</button>
{/snippet}

<TabTitle />
<Toasts toasterName="payroll-toaster" />

<Page>
	<Page.Header>
		<Page.Header.Table>
			<div class="w-52 max-w-full"><input.Text type="search" size="sm" placeholder={g('Ara')} aria-label={g('Ara')} bind:value={search} /></div>
			<input.Bool value={onlyDiff} text={g('Yalnızca fark olanlar')} onValueChange={(a) => !a.initial && (onlyDiff = a.value)} />
			<VersionBar version={data?.version ?? null} />
			{#snippet actions()}
				{#if editable && data?.rows.length && can(access, RESOURCE, 'delete')}{@render tool(g('İcmali sil'), 'delete', remove, true)}{/if}
				{#if data?.rows.length && can(access, RESOURCE, 'export')}{@render tool(g('Karşılaştırmayı indir'), 'download', exportAll)}{/if}
				{#if editable && uploads}
					{@render tool(g('Şablon'), 'download', template)}
					{@render tool(g('Yükle'), 'file', () => upload?.pick())}
				{/if}
			{/snippet}
		</Page.Header.Table>
	</Page.Header>
	<Page.Main>
		{#if query.error}
			<Page.Main.Empty title={t('error')} description={errorText(query.error)} />
		{:else if data && !data.version}
			<Page.Main.Empty icon="info" title={g('Versiyon seçilmedi')} description={g('Önce "Bütçe dönemi" ekranından bir versiyon seçin.')} />
		{:else if data?.version && data.rows.length === 0}
			<Page.Main.Empty
				icon="info"
				title={g('{month} bordrosu henüz yüklenmedi', { month: monthLabel(data.version.lastPayrollMonth) })}
				description={g('Şablonu indirip doldurun ya da şirketin kendi XLSX dosyasını yükleyin.')}
			/>
		{:else if data}
			<div class="flex h-full min-h-0 flex-col">
				<div class="border-line flex flex-wrap gap-x-4 gap-y-1 border-b px-4 py-2 text-sm" data-testid="payroll-status">
					<span>{g('{month} bordrosu, {count} kişi', { month: monthLabel(data.version!.lastPayrollMonth), count: data.rows.length })}</span>
					{#if data.problem}<span class="text-danger-text">{g(data.problem.message, data.problem.params)}</span>
					{:else}<span class={different ? 'text-warning-text' : 'text-success-text'}>{g('Uygulamanın hesabından farklı: {count} kişi', { count: different })}</span>{/if}
					{#if data.pending}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<a class="text-accent-text hover:underline" href="/app/butce/hesap/yinelenen">{g('Kontrol bekleyen ödeme: {count}', { count: data.pending })}</a>
					{/if}
				</div>
				<div class="min-h-0 flex-1">
					<Page.Main.Table>
						<dt.DataTable {list} {columns} exportable={false} onRowActivate={(row) => drawer.show('view', row.id)}>
							{#snippet dataRow(dr)}
								<dt.DataRow {dr}>
									{#snippet dataCell(dc)}
										{const field = $derived(String(dc.col.data.field))}
										{#if field === 'gross' || LISTED.includes(field)}
											<dt.DataCell {dr} {dc} class={field !== 'gross' && dc.value ? 'text-warning-text' : undefined}>
												<span data-slc-value>{typeof dc.value === 'number' ? money(dc.value) : '—'}</span>
											</dt.DataCell>
										{:else}<dt.DataCell {dr} {dc} />{/if}
									{/snippet}
								</dt.DataRow>
							{/snippet}
						</dt.DataTable>
					</Page.Main.Table>
				</div>
			</div>
		{/if}
	</Page.Main>
	<Page.Drawer>
		<Drawer bind:this={drawer.ref} {@attach drawer.watch} onBeforeClose={drawer.beforeClose}>
			{const row = $derived(byId.get(drawer.id))}
			{#if row && data}
				<DrawerFormContent>
					<DrawerFormContent.Header label={`${row.code} ${row.name}`}>
						<input.Button icon="close" iconOnly label={t('close')} class="rounded-full!" variant="ghost" color="neutral" onclick={drawer.close} />
					</DrawerFormContent.Header>
					<div class="overflow-y-auto p-4 text-sm">
						<table class="w-full tabular-nums" data-testid="payroll-detail">
							<thead class="text-fg-muted">
								<tr>
									<th></th><th class="text-right">{g('İcmal')}</th><th class="text-right">{g('Uygulama')}</th><th class="text-right">{g('Fark')}</th>
								</tr>
							</thead>
							<tbody>
								{#each payrollFields.filter((c) => row.payroll[c.key] !== undefined || row.check?.[c.key]) as c (c.key)}
									{const value = $derived(row.payroll[c.key])}
									{const own = $derived(row.check?.[c.key])}
									{const diff = $derived(diffOf(row, c.key))}
									<tr class="border-line border-t">
										<td class="py-1">{g(c.header)}</td>
										<td class="text-right">{value === undefined ? '—' : c.type === 'int' ? value : kurus(value)}</td>
										<td class="text-right">{own === undefined ? '' : kurus(own)}</td>
										<td class={['text-right', diff && 'text-warning-text']}>{diff === null ? '' : kurus(diff)}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
				</DrawerFormContent>
			{/if}
		</Drawer>
	</Page.Drawer>
</Page>

{#if data?.version}
	<PayrollUpload
		bind:this={upload}
		versionId={data.version.id}
		columns={data.screen.sheets[0].columns}
		onDone={(r) => toaster.success(g('{count} kişinin icmali kaydedildi', { count: r.create + r.update }))}
	/>
{/if}

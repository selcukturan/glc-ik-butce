<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { can } from '#lib/app/acl/access.js';
	import { t } from '#lib/app/localization/index.js';
	import { tooltip } from '#lib/attachments/index.js';
	import { Icon } from '#lib/components/icons/index.js';
	import { DrawerFormContent, Page, TabTitle } from '#lib/components/templates/index.js';
	import { confirm } from '#lib/components/ui/confirm/index.js';
	import * as dt from '#lib/components/ui/datatable/index.js';
	import { createHashDrawer, Drawer } from '#lib/components/ui/drawer/index.js';
	import * as input from '#lib/components/ui/inputs/index.js';
	import { createToaster, Toasts } from '#lib/components/ui/toast/index.js';
	import { getMyAccess } from '#lib/remotes/acl.remote.js';
	import { downloadXlsx } from '#lib/utils/xlsx-download.js';
	import { Work } from '../actions.svelte.js';
	import { monthRange } from '../engine/month.js';
	import { cellText, errorText, isNumeric } from '../format.js';
	import { g } from '../i18n/index.js';
	import { applyUpload, approveRows, createRow, deleteRows, getLastUpload, getScreen, logExport, previewUpload, undoUpload, updateRow } from '../remotes/sheet.remote.js';
	import { SCREENS } from '../sheets/definitions.js';
	import { columnsOf, fold, monthLabel, parseMonth, type Column, type ListedRow, type Row, type RowError, type SheetDef } from '../sheets/types.js';
	import { screenSheets, writeWorkbook } from '../sheets/workbook.js';
	import EntryPreview from './EntryPreview.svelte';
	import RowForm from './RowForm.svelte';
	import UploadDialog from './UploadDialog.svelte';
	import VersionBar from './VersionBar.svelte';

	/**
	 * Tanımından üretilen giriş ekranı: sekmeler, arama, tablo, form, XLSX şablonu, dışa aktarma ve yükleme.
	 * Sayfa yalnızca `<SheetScreen screen="butce.hesap.prim" />` yazar.
	 */
	type Props = {
		screen: string;
		/** Başlıktaki ek düğmeler */
		actions?: Snippet<[Work]>;
		/** Çekmecede başka komutlar (#cmd=…) */
		drawerContent?: Snippet<[{ cmd: string; id: string; close: () => void }]>;
		/** Satırdaki ek düğmeler */
		rowActions?: Snippet<[{ sheet: SheetDef; row: ListedRow; show: (cmd: string, id: string) => void }]>;
	};
	const { screen, actions: extraActions, drawerContent, rowActions }: Props = $props();

	// Ekranın anahtarı her sayfada sabittir
	const def = untrack(() => SCREENS[screen]);
	const toaster = createToaster({ name: 'sheet-toaster' });
	const drawer = createHashDrawer();
	let active = $state(def.sheets[0].key);
	let search = $state('');
	let selected = $state<string[]>([]);
	let upload = $state<ReturnType<typeof UploadDialog>>();
	let table = $state<ReturnType<typeof dt.DataTable<TableRow>>>();

	const sheet = $derived(def.sheets.find((s) => s.key === active)!);
	const query = $derived(getScreen(screen));
	const data = $derived(query.current);
	/** Açık sayfa versiyona mı bağlı? Aynı ekranda ortak sayfa da olabilir (yasal tutarlar). */
	const versioned = $derived(data?.versioned[active] ?? false);
	const period = $derived(data?.version ?? null);
	const columns = $derived(columnsOf(sheet, period));
	const rows = $derived(data?.rows[active] ?? []);
	const byId = $derived(new Map(rows.map((r) => [r.id, r])));
	const months = $derived(period ? monthRange(period.firstMonth, period.lastMonth).map(monthLabel) : []);

	// Ay kolonu 'aa.yyyy' metnidir; tabloda zaman sırasıyla dizilsin diye sayıya çevrilir
	type TableRow = Row & { id: string };
	const monthKeys = $derived(columns.filter((c) => c.type === 'month').map((c) => c.key));
	const tableRows = $derived.by((): TableRow[] => {
		const q = fold(search);
		const found = q ? rows.filter((r) => columns.some((c) => fold(cellText(c, r[c.key])).includes(q))) : rows;
		return monthKeys.length ? found.map((r) => ({ ...r, ...Object.fromEntries(monthKeys.map((k) => [k, r[k] ? parseMonth(String(r[k])) : null])) })) : found;
	});
	const lists = Object.fromEntries(def.sheets.map((s) => [s.key, dt.createLocalList(() => (active === s.key ? tableRows : []), { sort: s.defaultSort })]));

	const columnOf = $derived(new Map(columns.map((c) => [c.key, c])));
	const show = (c: Column, value: unknown) => (c.type === 'month' && typeof value === 'number' ? monthLabel(value) : cellText(c, value as Row[string]));
	const footers = $derived(
		sheet.months && rows.length ? [Object.fromEntries(columns.filter((c) => c.group === 'months' || c.key === 'annualAmount').map((c) => [c.key, 'sum(2)']))] : []
	);

	const pendingCount = $derived(rows.filter((r) => String(r.origin ?? '').startsWith('Kontrol bekliyor')).length);

	const args = () => ({ versionId: data?.version?.id ?? null, sheet: active });
	const save = async (id: string | null, cells: Row) => {
		const clean = Object.fromEntries(columns.filter((c) => c.type !== 'info').map((c) => [c.key, cells[c.key] ?? null]));
		const { errors } =
			id === null ? await createRow({ screen, row: { ...args(), id: null, cells: clean } }) : await updateRow({ screen, row: { ...args(), id, cells: clean } });
		if (!errors.length) {
			toaster.success(t('toast_saved_title'));
			drawer.closeClean();
		}
		return errors;
	};
	const worker = new Work(toaster);
	const work = worker.run;
	const remove = async (ids: string[]) => {
		if (!(await confirm({ message: g('{count} kayıt silinsin mi?', { count: ids.length }), yes: t('delete'), no: t('close'), danger: true }))) return;
		await work(async () => {
			await deleteRows({ screen, rows: { ...args(), ids } });
			table?.helpers.clearSelection();
			toaster.success(g('Silindi'));
		});
	};
	const approve = (ids: string[]) =>
		work(async () => {
			const n = await approveRows({ screen, rows: { ...args(), ids } });
			table?.helpers.clearSelection();
			toaster.success(g('{count} kayıt onaylandı', { count: n }));
		});
	const fileName = (suffix: string) => `${def.file}${suffix}.xlsx`;
	const template = () => work(async () => downloadXlsx(await writeWorkbook(screenSheets(def, period, data?.options ?? {}, null)), fileName('-sablon')));
	const exportAll = () =>
		work(async () => {
			const all = data!.rows;
			await logExport({ screen, versionId: data!.version?.id ?? null, rows: Object.values(all).reduce((a, r) => a + r.length, 0) });
			downloadXlsx(await writeWorkbook(screenSheets(def, period, data!.options, all)), fileName(''));
		});
	/** Kapsamlı ödeme girişleri: dağılım önizlenir, son yükleme geri alınır */
	const isEntry = (s: SheetDef) => s.columns.some((c) => c.key === 'companyId') && s.columns.some((c) => c.key === 'jobTypeId') && screen.startsWith('butce.hesap.');
	// .current ayrı okunur: aynı $derived içinde okununca yüklemeden sonra tazelenmiyor
	const lastUpload = $derived(def.sheets.some(isEntry) ? getLastUpload(screen) : null);
	const last = $derived(lastUpload?.current);
	const undo = async () => {
		const { batch, count } = last!;
		if (
			await confirm({
				message: g('Son yüklemenin eklediği {count} kayıt silinsin mi? Yüklemenin güncellediği eski kayıtlar değişmez.', { count }),
				yes: g('Yüklemeyi geri al'),
				no: t('close'),
				danger: true
			})
		)
			await work(async () => {
				const n = await undoUpload({ screen, versionId: data!.version!.id, batch });
				toaster.success(g('{count} kayıt silindi', { count: n }));
			});
	};
	const open = (key: string) => {
		active = key;
		table?.helpers.clearSelection();
	};

	// await en sonda (bkz. altyapı sayfaları): sonrasında bileşen bağlamı yoktur
	await getMyAccess();
	const access = $derived(getMyAccess().current?.access ?? {});
	const ready = $derived(Boolean(data) && (!versioned || Boolean(data?.version)));
	const editable = $derived(ready && Boolean(data?.editable[active]));
	const allow = $derived({
		create: editable && !sheet.fixed && can(access, screen, 'create'),
		update: editable && can(access, screen, 'update'),
		delete: editable && !sheet.fixed && can(access, screen, 'delete'),
		export: ready && can(access, screen, 'export')
	});
	const canSelect = $derived(allow.delete || (allow.update && pendingCount > 0));
	const tableColumns = $derived<dt.Column<TableRow>[]>([
		...(canSelect ? [{ field: '_select', type: 'select' } as dt.Column<TableRow>] : []),
		{ field: '_actions', type: 'actions', label: 'dt_actions', width: '110px' },
		...columns
			.filter((c) => !c.formOnly)
			.map((c): dt.Column<TableRow> => ({
				field: c.key,
				label: g(c.header),
				type: isNumeric(c) ? 'number' : c.type === 'date' ? 'date' : 'text',
				width: `${c.width ?? 150}px`
			}))
	]);
</script>

{#snippet entryPreview({ cells, onErrors }: { cells: () => Row; onErrors: (errors: RowError[]) => void })}
	<EntryPreview {screen} sheet={active} versionId={data!.version!.id} id={drawer.cmd === 'create' ? null : drawer.id} {cells} {onErrors} />
{/snippet}

{#snippet closeButton()}
	<input.Button icon="close" iconOnly label={t('close')} class="rounded-full!" variant="ghost" color="neutral" onclick={drawer.close} />
{/snippet}

{#snippet tool(label: string, icon: 'download' | 'file' | 'plus', onclick: () => void)}
	<button type="button" class="slc-btn-outline h-9 px-3" {onclick} disabled={worker.busy}><Icon name={icon} size={16} />{label}</button>
{/snippet}

<TabTitle />
<Toasts toasterName="sheet-toaster" />

<Page>
	<Page.Header>
		<Page.Header.Table>
			{#if def.sheets.length > 1}
				<div class="bg-subtle flex max-w-full gap-1 overflow-x-auto rounded-lg p-1" role="tablist">
					{#each def.sheets as s (s.key)}
						<button
							type="button"
							role="tab"
							aria-selected={active === s.key}
							class={['rounded-md px-2.5 py-1 text-sm whitespace-nowrap', active === s.key ? 'bg-card text-fg font-medium shadow-sm' : 'text-fg-muted hover:text-fg']}
							onclick={() => open(s.key)}
						>
							{g(s.name)}<span class="text-fg-subtle ml-1 text-xs">{data?.rows[s.key]?.length ?? ''}</span>
						</button>
					{/each}
				</div>
			{/if}
			<div class="w-52 max-w-full"><input.Text type="search" size="sm" placeholder={g('Ara')} aria-label={g('Ara')} bind:value={search} /></div>
			<button type="button" class="slc-icon-button border-line-strong border" aria-label={t('refresh')} onclick={() => query.refresh()} {@attach tooltip(t('refresh'))}>
				<Icon name={query.loading ? 'loader' : 'refresh'} size={16} class={query.loading ? 'animate-spin' : ''} />
			</button>
			{#if versioned}<VersionBar version={data?.version ?? null} />{/if}
			{#snippet actions()}
				{#if allow.update && pendingCount > 0}
					<button type="button" class="slc-btn-outline h-9 px-3" disabled={worker.busy} onclick={() => approve(selected)}>
						<Icon name="check_check" size={16} />
						{selected.length ? g('Seçilenleri onayla') : g('Bekleyenleri onayla ({count})', { count: pendingCount })}
					</button>
				{/if}
				{#if allow.delete && selected.length}
					<button type="button" class="slc-btn-outline text-danger-text! h-9 px-3" disabled={worker.busy} onclick={() => remove(selected)}>
						<Icon name="delete" size={16} />{g('Sil ({count})', { count: selected.length })}
					</button>
				{/if}
				{@render extraActions?.(worker)}
				{#if allow.delete && last}
					<button type="button" class="slc-btn-ghost h-9 px-3" disabled={worker.busy} onclick={undo}>{g('Yüklemeyi geri al')}</button>
				{/if}
				{#if allow.create && allow.update}
					{@render tool(g('Şablon'), 'download', template)}
					{@render tool(g('Yükle'), 'file', () => upload?.pick())}
				{/if}
				{#if allow.export}{@render tool(g('Dışa aktar'), 'download', exportAll)}{/if}
				{#if allow.create}
					<button type="button" class="slc-btn-primary h-9 px-3" onclick={() => drawer.show('create')}><Icon name="plus" size={16} />{t('create')}</button>
				{/if}
			{/snippet}
		</Page.Header.Table>
	</Page.Header>
	<Page.Main>
		{#if query.error}
			<Page.Main.Empty title={t('error')} description={errorText(query.error)} />
		{:else if data && versioned && !data.version}
			<Page.Main.Empty icon="info" title={g('Versiyon seçilmedi')} description={g('Önce "Bütçe dönemi" ekranından bir versiyon seçin.')}>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a class="slc-btn-primary h-9 px-3" href="/app/butce/yonetim/donem">{g('Bütçe dönemi')}</a>
			</Page.Main.Empty>
		{:else}
			<div class="flex h-full min-h-0 flex-col">
				<details class="border-line text-fg-muted border-b px-4 py-2 text-sm">
					<summary class="cursor-pointer select-none">{g('Nasıl kullanılır?')}</summary>
					<ul class="mt-1 list-disc pl-5">
						{#each def.help as line (line)}<li>{g(line)}</li>{/each}
					</ul>
				</details>
				<div class="min-h-0 flex-1">
					{#key active}
						<Page.Main.Table>
							<dt.DataTable
								bind:this={table}
								list={lists[active]}
								columns={tableColumns}
								{footers}
								persist="glc-{screen}-{active}"
								exportable={false}
								selection={canSelect ? 'multiple' : 'none'}
								onSelectionChange={(ids) => (selected = ids as string[])}
								onRowActivate={(row) => drawer.show(allow.update ? 'update' : 'view', String(row.id))}
								rowClass={(row) => (row.active === false ? 'opacity-60' : undefined)}
							>
								{#snippet dataRow(dr)}
									<dt.DataRow {dr}>
										{#snippet dataCell(dc)}
											{const column = $derived(columnOf.get(dc.col.data.field))}
											{#if dc.col.data.type === 'actions'}
												<dt.DataCell {dr} {dc}>
													<div class="flex h-full w-full items-center justify-center gap-1">
														{#if allow.update}
															<dt.ActionButton label={t('update')} icon="update" onclick={() => drawer.show('update', dr.row.id)} />
														{:else}
															<dt.ActionButton label={t('view')} icon="view" onclick={() => drawer.show('view', dr.row.id)} />
														{/if}
														{@render rowActions?.({ sheet, row: byId.get(dr.row.id)!, show: drawer.show })}
														{#if allow.delete}
															<dt.ActionButton label={t('delete')} icon="delete" class="text-danger-text!" onclick={() => remove([dr.row.id])} />
														{/if}
													</div>
												</dt.DataCell>
											{:else if column && column.type !== 'date'}
												{const text = $derived(show(column, dc.value))}
												<dt.DataCell {dr} {dc} class={column.key === 'origin' && text.startsWith(g('Kontrol bekliyor')) ? 'text-warning-text' : undefined}>
													<span class="block min-w-0 truncate" data-slc-value>{text}</span>
												</dt.DataCell>
											{:else}
												<dt.DataCell {dr} {dc} />
											{/if}
										{/snippet}
									</dt.DataRow>
								{/snippet}
							</dt.DataTable>
						</Page.Main.Table>
					{/key}
				</div>
			</div>
		{/if}
	</Page.Main>
	<Page.Drawer>
		<Drawer bind:this={drawer.ref} {@attach drawer.watch} onBeforeClose={drawer.beforeClose}>
			{#if data && drawer.cmd === 'create' && allow.create}
				<DrawerFormContent>
					<DrawerFormContent.Header label={t('create')}>{@render closeButton()}</DrawerFormContent.Header>
					<RowForm
						{columns}
						{months}
						options={data.options}
						save={(cells) => save(null, cells)}
						onChange={drawer.setChanged}
						onClose={drawer.close}
						extra={isEntry(sheet) ? entryPreview : undefined}
					/>
				</DrawerFormContent>
			{:else if data && (drawer.cmd === 'update' || drawer.cmd === 'view')}
				{const row = $derived(byId.get(drawer.id))}
				{const readonly = $derived(drawer.cmd === 'view' || !allow.update)}
				<DrawerFormContent>
					<DrawerFormContent.Header label={readonly ? t('view') : t('update')}>{@render closeButton()}</DrawerFormContent.Header>
					{#if row}
						{#key drawer.id}
							<RowForm
								{columns}
								{row}
								{months}
								{readonly}
								options={data.options}
								alwaysSave={String(row.origin ?? '').startsWith('Kontrol bekliyor')}
								save={(cells) => save(drawer.id, cells)}
								onChange={drawer.setChanged}
								onClose={drawer.close}
								extra={isEntry(sheet) && !readonly ? entryPreview : undefined}
							/>
						{/key}
					{:else}
						<p class="p-4">{g('Kayıt bulunamadı.')}</p>
					{/if}
				</DrawerFormContent>
			{:else if drawer.cmd}
				{@render drawerContent?.({ cmd: drawer.cmd, id: drawer.id, close: drawer.close })}
			{/if}
		</Drawer>
	</Page.Drawer>
</Page>

<UploadDialog
	bind:this={upload}
	screen={def}
	{period}
	preview={(sheets) => previewUpload({ screen, upload: { versionId: data?.version?.id ?? null, sheets } })}
	apply={(sheets) => applyUpload({ screen, upload: { versionId: data?.version?.id ?? null, sheets } })}
	onDone={(n) => toaster.success(g('{count} kayıt yüklendi', { count: n }))}
/>

<script lang="ts">
	import { untrack } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import { page } from '$app/state';
	import { can } from '#lib/app/acl/access.js';
	import { t } from '#lib/app/localization/index.js';
	import { Icon } from '#lib/components/icons/index.js';
	import { DrawerFormContent, Page, TabTitle } from '#lib/components/templates/index.js';
	import * as dt from '#lib/components/ui/datatable/index.js';
	import { createHashDrawer, Drawer } from '#lib/components/ui/drawer/index.js';
	import * as input from '#lib/components/ui/inputs/index.js';
	import { createToaster, Toasts } from '#lib/components/ui/toast/index.js';
	import { getMyAccess } from '#lib/remotes/acl.remote.js';
	import { downloadXlsx } from '#lib/utils/xlsx-download.js';
	import { Work } from '#lib/glc/actions.svelte.js';
	import PersonDetail from '#lib/glc/components/PersonDetail.svelte';
	import { STATUS } from '#lib/glc/components/VersionBar.svelte';
	import { errorText, kurus, lira, money, plain } from '#lib/glc/format.js';
	import { g } from '#lib/glc/i18n/index.js';
	import { personSheet, summarySheet, transferSheets } from '#lib/glc/reports/export.js';
	import { addTo, buildTree, compareRows, DIMENSIONS, GROUPINGS, sum, type AmountRow } from '#lib/glc/reports/tree.js';
	import { getPersonReport, getReportVersions, getSummary, getTransfer, logDownload } from '#lib/glc/remotes/reports.remote.js';
	import { fold, FOLLOWING_YEARS, monthLabel } from '#lib/glc/sheets/types.js';
	import { writeWorkbook } from '#lib/glc/sheets/workbook.js';

	const RESOURCE = 'butce.rapor.rapor';
	type Report = 'summary' | 'plan' | 'persons' | 'compare';
	const REPORTS: Record<Report, string> = { summary: 'Aylık özet', plan: '5 yıllık plan', persons: 'Kişi bazlı', compare: 'Versiyon karşılaştırma' };
	const FILES: Record<Report, string> = { summary: 'butce-ozet', plan: 'bes-yillik-plan', persons: 'kisi-bazli-butce', compare: 'versiyon-karsilastirma' };

	const toaster = createToaster({ name: 'report-toaster' });
	const work = new Work(toaster);
	const drawer = createHashDrawer();
	// Adresteki seçim yalnızca açılışta okunur
	const params = untrack(() => page.url.searchParams);
	const wanted = params.get('rapor');

	let report = $state<Report>(wanted !== null && wanted in REPORTS ? (wanted as Report) : 'summary');
	let chosen = $state<number | null>(Number(params.get('versiyon')) || null);
	let chosenOther = $state<number | null>(null);
	let chosenYear = $state<number | null>(null);
	let grouping = $state(0);
	let search = $state('');
	/** Kullanıcının elle açtığı ya da kapattığı gruplar */
	const toggled = new SvelteMap<string, boolean>();

	const versionsQuery = getReportVersions();
	const versions = $derived(versionsQuery.current?.versions ?? []);
	const version = $derived(versions.find((v) => v.id === chosen) ?? versions.find((v) => v.id === versionsQuery.current?.selected));
	// Karşılaştırmanın öbür tarafı: önce yayındaki, yoksa listedeki ilk başka versiyon
	const others = $derived(versions.filter((v) => v.id !== version?.id));
	const other = $derived(others.find((v) => v.id === chosenOther) ?? others.find((v) => v.status === 'published') ?? others[0]);
	const label = (v: (typeof versions)[number]) => `${v.period} / ${v.scenario} / v${v.no} (${g(STATUS[v.status])})`;

	const outdated = $derived((report === 'compare' ? [other, version] : [version]).filter((v) => v?.stale && v.status === 'draft').map((v) => `${v!.scenario} v${v!.no}`));

	const years = $derived.by(() => {
		if (!version) return [];
		const from = Math.floor(version.firstMonth / 100);
		return Array.from({ length: Math.floor(version.lastMonth / 100) + FOLLOWING_YEARS - from + 1 }, (_, i) => from + i);
	});
	const year = $derived(chosenYear !== null && years.includes(chosenYear) ? chosenYear : version ? Math.floor(version.lastMonth / 100) : 0);

	const summaryQuery = $derived(version && report !== 'persons' ? getSummary({ versionId: version.id, year: report === 'plan' ? null : year }) : null);
	const otherQuery = $derived(other && report === 'compare' ? getSummary({ versionId: other.id, year }) : null);
	const personQuery = $derived(version && report === 'persons' ? getPersonReport({ versionId: version.id, year }) : null);
	const active = $derived([versionsQuery, summaryQuery, otherQuery, personQuery].filter((q) => q !== null));
	const failed = $derived(active.find((q) => q.error)?.error);
	const loading = $derived(active.some((q) => q.loading));

	const columnLabel = (c: number) => (c > 9999 ? monthLabel(c) : String(c));
	const q = $derived(fold(search));
	const amountRows = $derived.by((): AmountRow[] => {
		const main = summaryQuery?.current;
		if (!main) return [];
		if (report === 'compare' && !otherQuery?.current) return [];
		const rows = report === 'compare' ? compareRows(otherQuery!.current!.rows, main.rows) : main.rows;
		return q ? rows.filter((r) => [r.company, r.costCenter, r.account, r.budget, r.item].some((x) => fold(x).includes(q))) : rows;
	});
	const personRows = $derived((personQuery?.current?.rows ?? []).filter((r) => !q || [r.code, r.name, r.company, r.center].some((x) => fold(x).includes(q))));
	const headers = $derived(
		report === 'compare'
			? [other ? `${other.scenario} v${other.no}` : '', version ? `${version.scenario} v${version.no}` : '', g('Fark')]
			: ((report === 'persons' ? personQuery?.current?.columns : summaryQuery?.current?.columns) ?? []).map(columnLabel)
	);
	const withTotal = $derived(report !== 'compare');

	// Tablo satırı: tutarlar m0, m1… alanlarında TL'dir
	type TableRow = {
		id: string;
		depth: number;
		label: string;
		hasChildren: boolean;
		open: boolean;
		company: string;
		center: string;
		code: string;
		total: number;
	} & Record<string, unknown>;
	const spread = (amounts: number[]) => Object.fromEntries(amounts.map((a, i) => [`m${i}`, lira(a)]));
	const tableRows = $derived.by((): TableRow[] => {
		if (report === 'persons')
			return personRows.map((r) => ({
				...spread(r.amounts),
				id: String(r.id),
				depth: 0,
				label: r.name,
				hasChildren: false,
				open: false,
				company: r.company,
				center: r.center,
				code: r.code,
				total: lira(sum(r.amounts))
			}));
		// Aramada bulunanlar görünsün diye gruplar açık gelir
		return buildTree(amountRows, GROUPINGS[grouping], (id, depth) => toggled.get(id) ?? (q !== '' || depth < 1), g('(kod tanımlı değil)')).map((r) => ({
			...spread(r.amounts),
			...r,
			total: lira(r.total),
			company: '',
			center: '',
			code: ''
		}));
	});
	const totals = $derived.by(() => {
		const out = headers.map(() => 0);
		for (const r of report === 'persons' ? personRows : amountRows) addTo(out, r.amounts);
		return out;
	});
	const people = $derived(report === 'summary' || report === 'plan' ? (summaryQuery?.current?.people ?? []) : []);
	const list = dt.createLocalList(() => tableRows);

	const columns = $derived.by((): dt.Column<TableRow>[] => {
		const persons = report === 'persons';
		const text = (field: string, name: string, width: `${number}px`): dt.Column<TableRow> => ({ field, label: name, type: 'text', width, sortable: persons });
		return [
			...(persons ? [text('code', g('Sicil no'), '110px')] : []),
			text('label', persons ? g('Ad soyad') : GROUPINGS[grouping].map((d) => g(DIMENSIONS[d])).join(' › '), persons ? '200px' : '340px'),
			...(persons ? [text('company', g('Şirket'), '150px'), text('center', g('Maliyet merkezi'), '140px')] : []),
			...[...headers.map((h, i) => [`m${i}`, h]), ...(withTotal ? [['total', g('Toplam')]] : [])].map(([field, name]): dt.Column<TableRow> => ({
				field,
				label: name,
				type: 'number',
				width: '150px',
				sortable: persons
			}))
		];
	});
	const footers = $derived.by((): dt.Footer<TableRow>[] => {
		const amounts: dt.Footer<TableRow> = { label: g('Toplam'), ...Object.fromEntries(totals.map((x, i) => [`m${i}`, kurus(x)])), total: kurus(sum(totals)) };
		// Kişi sayısı bütün kapsamındır; arama yapılınca gösterilmez
		if (!people.length || q) return [amounts];
		return [amounts, { label: g('Kişi sayısı'), ...Object.fromEntries(people.map((x, i) => [`m${i}`, plain(Math.round(x * 10) / 10)])) }];
	});

	const download = () =>
		work.run(async () => {
			if (!version) return;
			const count = report === 'persons' ? personRows.length : amountRows.length;
			await logDownload({ versionId: version.id, report, filter: search.slice(0, 500), rows: count });
			const name = report === 'plan' ? REPORTS.plan : `${REPORTS[report]} ${year}`;
			const sheet = report === 'persons' ? personSheet(name, headers, personRows) : summarySheet(name, headers, amountRows, withTotal);
			downloadXlsx(await writeWorkbook([sheet]), `${FILES[report]}${report === 'plan' ? '' : `-${year}`}.xlsx`);
		});
	const transfer = () =>
		work.run(async () => {
			if (!version) return;
			const tables = await getTransfer(version.id);
			downloadXlsx(await writeWorkbook(transferSheets(tables)), `aktarim-${tables.year}.xlsx`);
		});

	await getMyAccess();
	const access = $derived(getMyAccess().current?.access ?? {});
	const seesPersons = $derived(can(access, RESOURCE, 'view'));
	const exports = $derived(can(access, RESOURCE, 'export'));
	const published = $derived(version?.status === 'published' || version?.status === 'archived');
	const tabs = $derived((Object.keys(REPORTS) as Report[]).filter((r) => r !== 'persons' || seesPersons));
</script>

<TabTitle />
<Toasts toasterName="report-toaster" />

<Page>
	<Page.Header>
		<Page.Header.Table>
			<div class="bg-subtle flex max-w-full gap-1 overflow-x-auto rounded-lg p-1" role="tablist">
				{#each tabs as r (r)}
					<button
						type="button"
						role="tab"
						aria-selected={report === r}
						class={['rounded-md px-2.5 py-1 text-sm whitespace-nowrap', report === r ? 'bg-card text-fg font-medium shadow-sm' : 'text-fg-muted hover:text-fg']}
						onclick={() => (report = r)}
					>
						{g(REPORTS[r])}
					</button>
				{/each}
			</div>
			{#snippet actions()}
				{#if exports && version}
					<button type="button" class="slc-btn-outline h-9 px-3" disabled={work.busy || !tableRows.length} onclick={download}>
						<Icon name="download" size={16} />{g('Raporu indir')}
					</button>
					<button
						type="button"
						class="slc-btn-primary h-9 px-3"
						disabled={work.busy || !published}
						title={published ? undefined : g('Aktarım, versiyon yayına alınınca açılır.')}
						onclick={transfer}
					>
						<Icon name="download" size={16} />{g('Aktarım dosyası')}
					</button>
				{/if}
			{/snippet}
		</Page.Header.Table>
	</Page.Header>
	<Page.Main>
		{#if failed}
			<Page.Main.Empty title={t('error')} description={errorText(failed)} />
		{:else if versionsQuery.current && !versionsQuery.current.hasScope}
			<Page.Main.Empty
				icon="info"
				title={g('Veri kapsamınız yok')}
				description={g('Yöneticiniz "Veri kapsamı" ekranından size şirket ya da maliyet merkezi vermelidir.')}
			/>
		{:else if versionsQuery.current && !version}
			<Page.Main.Empty icon="info" title={g('Gösterilecek rapor yok')} description={g('Raporlar, bütçe hesaplanınca açılır.')} />
		{:else}
			<div class="flex h-full min-h-0 flex-col">
				<div class="border-line flex flex-wrap items-center gap-2 border-b px-4 py-2 text-sm">
					<div class="w-72 max-w-full">
						<input.Select
							size="sm"
							required
							aria-label={g('Versiyon')}
							options={versions.map((v) => ({ value: String(v.id), label: label(v) }))}
							value={String(version?.id ?? '')}
							onValueChange={(a) => !a.initial && (chosen = Number(a.value))}
						/>
					</div>
					{#if report === 'compare' && other}
						<span class="text-fg-muted">{g('şununla:')}</span>
						<div class="w-72 max-w-full">
							<input.Select
								size="sm"
								required
								aria-label={g('Karşılaştırılan versiyon')}
								options={others.map((v) => ({ value: String(v.id), label: label(v) }))}
								value={String(other.id)}
								onValueChange={(a) => !a.initial && (chosenOther = Number(a.value))}
							/>
						</div>
					{/if}
					{#if report !== 'plan'}
						<div class="w-28">
							<input.Select
								size="sm"
								required
								aria-label={g('Yıl')}
								options={years.map((y) => ({ value: String(y), label: String(y) }))}
								value={String(year)}
								onValueChange={(a) => !a.initial && (chosenYear = Number(a.value))}
							/>
						</div>
					{/if}
					{#if report !== 'persons'}
						<div class="w-60">
							<input.Select
								size="sm"
								required
								aria-label={g('Gruplama')}
								options={GROUPINGS.map((x, i) => ({ value: String(i), label: g('{name} ile başla', { name: g(DIMENSIONS[x[0]]) }) }))}
								value={String(grouping)}
								onValueChange={(a) => {
									if (a.initial) return;
									grouping = Number(a.value);
									toggled.clear();
								}}
							/>
						</div>
					{/if}
					<div class="w-52 max-w-full"><input.Text type="search" size="sm" placeholder={g('Ara')} aria-label={g('Ara')} bind:value={search} /></div>
					{#if loading}<Icon name="loader" size={16} class="animate-spin" />{/if}
					{#if outdated.length}
						<span class="text-warning-text">{report === 'compare' ? g('Hesap güncel değil: {names}', { names: outdated.join(', ') }) : g('Hesap güncel değil')}</span>
					{/if}
				</div>
				{#if report === 'compare' && versionsQuery.current && !other}
					<Page.Main.Empty icon="info" title={g('Karşılaştırılacak başka versiyon yok')} description={g('En az iki hesaplanmış versiyon gerekir.')} />
				{:else}
					{#if personQuery?.current?.unassigned}
						<p class="text-fg-muted border-line border-b px-4 py-2 text-sm">
							{g('Kişisi belli olmayan ödemeler ({amount} TL) bu listede yoktur, aylık özettedir.', { amount: kurus(personQuery.current.unassigned) })}
						</p>
					{/if}
					<div class="min-h-0 flex-1" data-testid="report">
						{#key `${report}-${headers.length}`}
							<Page.Main.Table>
								<dt.DataTable
									{list}
									{columns}
									{footers}
									exportable={false}
									onRowActivate={(row) => (report === 'persons' ? drawer.show('view', row.id) : row.hasChildren && toggled.set(row.id, !row.open))}
								>
									{#snippet dataRow(dr)}
										<dt.DataRow {dr}>
											{#snippet dataCell(dc)}
												{const field = $derived(dc.col.data.field)}
												{#if field === 'label' && report !== 'persons'}
													<dt.DataCell {dr} {dc} class={dr.row.depth === 0 ? 'font-semibold' : undefined}>
														<dt.TreeIndent depth={dr.row.depth} class="flex min-w-0 items-center gap-1">
															{#if dr.row.hasChildren}
																<button
																	type="button"
																	class="slc-icon-button size-6"
																	aria-expanded={dr.row.open}
																	aria-label={dr.row.label}
																	onclick={() => toggled.set(dr.row.id, !dr.row.open)}
																>
																	<Icon name="chevron_right" size={16} class={dr.row.open ? 'rotate-90' : ''} />
																</button>
															{:else}<span class="w-6"></span>{/if}
															<span class="truncate">{dr.row.label}</span>
														</dt.TreeIndent>
													</dt.DataCell>
												{:else if dc.col.data.type === 'number'}
													<dt.DataCell {dr} {dc} class={dr.row.hasChildren && dr.row.depth === 0 ? 'font-semibold' : undefined}>
														<span data-slc-value>{typeof dc.value === 'number' ? money(dc.value) : ''}</span>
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
				{/if}
			</div>
		{/if}
	</Page.Main>
	<Page.Drawer>
		<Drawer bind:this={drawer.ref} {@attach drawer.watch} onBeforeClose={drawer.beforeClose}>
			{#if version && drawer.cmd === 'view' && seesPersons}
				<DrawerFormContent>
					<DrawerFormContent.Header label={g('Kişinin bütçesi, {year}', { year })}>
						<input.Button icon="close" iconOnly label={t('close')} class="rounded-full!" variant="ghost" color="neutral" onclick={drawer.close} />
					</DrawerFormContent.Header>
					<PersonDetail versionId={version.id} personId={Number(drawer.id)} {year} />
				</DrawerFormContent>
			{/if}
		</Drawer>
	</Page.Drawer>
</Page>

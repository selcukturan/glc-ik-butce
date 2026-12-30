<script lang="ts">
	import { isHttpError } from '@sveltejs/kit';
	import { t } from '#lib/app/localization/index.js';
	import { Dialog } from '#lib/components/base/dialog/index.js';
	import * as input from '#lib/components/ui/inputs/index.js';
	import { readXlsx } from '#lib/utils/xlsx-read.js';
	import { errorText } from '../format.js';
	import { g } from '../i18n/index.js';
	import { applyPayroll, previewPayroll } from '../remotes/payroll.remote.js';
	import { IGNORE, type PayrollPreview } from '../sheets/payroll.js';
	import type { Cell, Column } from '../sheets/types.js';

	/** İcmal yükleme: şablon ya da şirketin kendi dosyası. Tanınmayan sütun eşlenir, sonuç gösterilir, onaylanınca kaydedilir. */
	type Props = { versionId: number; columns: Column[]; onDone: (preview: PayrollPreview) => void };
	const { versionId, columns, onDone }: Props = $props();

	let dialog = $state<ReturnType<typeof Dialog>>();
	let picker = $state<HTMLInputElement>();
	let name = $state('');
	let failure = $state('');
	let busy = $state(false);
	let result = $state<PayrollPreview>();
	/** Kullanıcının bu yüklemede seçtikleri */
	let chosen = $state<Record<string, string>>({});
	/** Dosyayı okuyunca eşlenmemiş olanlar: seçilince listeden düşmez, değiştirilebilir */
	let unknown = $state<string[]>([]);
	let file: { headers: string[]; rows: { line: number; cells: Cell[] }[] } = { headers: [], rows: [] };
	const SHOWN = 50;

	const targets = $derived([{ value: IGNORE, label: g('Yok say') }, ...columns.filter((c) => c.key !== 'remark').map((c) => ({ value: c.key, label: g(c.header) }))]);
	const unmapped = $derived(result ? unknown.filter((h) => !result!.mapping[h]) : []);
	const headerOf = (key: string) => columns.find((c) => c.key === key)?.header;
	const total = $derived(result ? result.create + result.update : 0);
	const ready = $derived(Boolean(result) && total > 0 && !result!.errors.length && !unmapped.length);

	/** Önceki dosyanın işi sürüyorsa yenisi seçilmez, pencere yeniden açılır: önizleme her zaman kaydedilecek dosyanındır */
	export const pick = () => (busy ? void dialog?.show() : picker?.click());

	const run = async (work: () => Promise<PayrollPreview>) => {
		busy = true;
		failure = '';
		try {
			return (result = await work());
		} catch (err) {
			failure = err instanceof Error && !isHttpError(err) ? err.message : errorText(err);
		} finally {
			busy = false;
		}
	};
	const args = () => ({ versionId, ...file, mapping: $state.snapshot(chosen) });

	/** Başlık satırı: ilk beş satırdan, metin hücresi en çok olan. Üstteki grup başlıkları seyrektir. */
	const read = async (blob: File) => {
		const book = await readXlsx(blob);
		const sheet = book.sheets.find((s) => s.name.trim() === 'Bordro icmali') ?? [...book.sheets].sort((a, b) => b.rows.length - a.rows.length)[0];
		const texts = sheet.rows.slice(0, 5).map((r) => r.filter((c) => typeof c === 'string' && c.trim() !== '').length);
		const at = texts.indexOf(Math.max(...texts));
		const headers = (sheet.rows[at] ?? []).map((c) => String(c ?? '').trim());
		const rows = sheet.rows
			.map((cells, i) => ({ line: i + 1, cells: headers.map((h, n) => (h ? (cells[n] ?? null) : null)) }))
			.slice(at + 1)
			.filter((r) => r.cells.some((c) => c !== null && String(c).trim() !== ''));
		if (rows.length === 0) throw new Error(g('Dosyada dolu satır yok.'));
		file = { headers, rows };
	};
	const choose = async () => {
		const picked = picker?.files?.[0];
		if (!picked || busy) return;
		picker!.value = '';
		name = picked.name;
		result = undefined;
		chosen = {};
		unknown = [];
		void dialog?.show();
		await run(async () => {
			await read(picked);
			return previewPayroll(args());
		});
		unknown = Object.entries(result ? (result as PayrollPreview).mapping : {})
			.filter(([, target]) => !target)
			.map(([h]) => h);
	};
	const map = async (header: string, target: string) => {
		chosen[header] = target;
		await run(() => previewPayroll(args()));
	};
	const ignoreRest = async () => {
		for (const h of unmapped) chosen[h] = IGNORE;
		await run(() => previewPayroll(args()));
	};
	const save = async () => {
		const done = await run(() => applyPayroll(args()));
		if (!done || done.errors.length) return;
		dialog?.hide(true);
		onDone(done);
	};
</script>

{#snippet people(title: string, list: string[])}
	{#if list.length}
		<details class="mt-2">
			<summary class="text-warning-text cursor-pointer">{title} ({list.length})</summary>
			<ul class="text-fg-muted mt-1 columns-2 pl-5">
				{#each list.slice(0, SHOWN) as x, i (i)}<li>{x}</li>{/each}
				{#if list.length > SHOWN}<li>{g('ve {count} kayıt daha', { count: list.length - SHOWN })}</li>{/if}
			</ul>
		</details>
	{/if}
{/snippet}

<input bind:this={picker} type="file" accept=".xlsx" class="sr-only" tabindex={-1} aria-hidden="true" onchange={choose} data-testid="payroll-input" />

<Dialog bind:this={dialog} class="bg-canvas text-fg border-line m-auto w-3xl max-w-[95vw] rounded-xl border p-0" aria-label={g('Bordro icmali yükle')}>
	<div class="flex max-h-[85vh] flex-col">
		<header class="border-line border-b p-4">
			<h2 class="font-semibold">{g('Bordro icmali yükle')}</h2>
			<p class="text-fg-subtle truncate text-sm">{name}</p>
		</header>
		<div class="min-h-32 flex-1 overflow-y-auto p-4 text-sm">
			{#if busy}<p role="status">{t('loading')}</p>{/if}
			{#if failure}<p class="text-danger-text" role="alert">{failure}</p>{/if}
			{#if unknown.length}
				<section data-testid="payroll-mapping">
					<div class="flex items-center gap-3">
						<h3 class="flex-1 font-semibold">{g('Tanınmayan sütunlar')}</h3>
						{#if unmapped.length}<button type="button" class="slc-btn-ghost h-8 px-2" disabled={busy} onclick={ignoreRest}>{g('Kalanları yok say')}</button>{/if}
					</div>
					<p class="text-fg-muted">{g('Her sütunun karşılığını seçin. Seçiminiz sonraki yüklemeler için saklanır.')}</p>
					{#each unknown as h (h)}
						<div class="mt-2 grid grid-cols-2 items-center gap-3">
							<span class="truncate" title={h}>{h}</span>
							<input.Select
								size="sm"
								aria-label={h}
								options={targets}
								value={result?.mapping[h] ?? ''}
								disabled={busy}
								onValueChange={(a) => !a.initial && map(h, String(a.value ?? ''))}
							/>
						</div>
					{/each}
				</section>
			{/if}
			{#if result}
				<section class="mt-3" data-testid="payroll-summary">
					<p>{g('{create} yeni kişi, {update} güncellenecek kişi', { create: result.create, update: result.update })}</p>
					<p>
						{g('{count} yinelenen ödeme "kontrol bekliyor" olarak taşınacak, {estimated} tanesinin tam tutarı hesaplandı.', {
							count: result.entries,
							estimated: result.estimated
						})}
					</p>
					{#if result.replaced}<p class="text-warning-text">{g('Önceki icmalden gelen {count} ödeme silinip yeniden yazılacak.', { count: result.replaced })}</p>{/if}
					{@render people(g('Dosyada olup personel listesinde olmayanlar, kaydedilmez'), result.onlyInFile)}
					{@render people(g('Personel listesinde olup dosyada olmayanlar'), result.onlyInList)}
					{@render people(g('Daha önce ayrılmış, bütçeye girmeyecek'), result.left)}
					{@render people(g('O ay ödemesi olmayan, bütçe dışına alınacak'), result.away)}
					{@render people(g('Ödemesi olup elle girilen kayıtla bütçe dışında kalanlar; kayıt değişmez'), result.stillAway)}
					{#if result.blanks.length}
						<details class="mt-2">
							<summary class="cursor-pointer">{g('Boş bırakılan bilgi sütunları')} ({result.blanks.length})</summary>
							<ul class="text-fg-muted mt-1 pl-5">
								{#each result.blanks as b (b.header)}<li>{g(b.header)}: {g('{count} kişi', { count: b.count })}</li>{/each}
							</ul>
						</details>
					{/if}
				</section>
				{#if result.errors.length}
					<h3 class="text-danger-text mt-4 font-semibold">
						{g('{count} hata var. Düzeltip yeniden yükleyin; hiçbir satır kaydedilmedi.', { count: result.errors.length })}
					</h3>
					<ul class="mt-2 flex flex-col gap-1" data-testid="payroll-errors">
						{#each result.errors.slice(0, 200) as e, i (i)}
							<li>
								<span class="text-fg-muted">{e.line ? g('satır {line}', { line: e.line }) : ''}{headerOf(e.column) ? ` ${g(headerOf(e.column)!)}` : ''}</span>
								{g(e.message, e.params)}
							</li>
						{/each}
					</ul>
				{/if}
			{/if}
		</div>
		<footer class="border-line flex justify-end gap-2 border-t p-4">
			<input.Button variant="ghost" color="neutral" label={t('close')} onclick={() => dialog?.hide(false)} />
			<input.Button label={g('Kaydet')} disabled={!ready} loading={busy} onclick={save} />
		</footer>
	</div>
</Dialog>

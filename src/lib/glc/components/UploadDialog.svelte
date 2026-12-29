<script lang="ts">
	import { isHttpError } from '@sveltejs/kit';
	import { t } from '#lib/app/localization/index.js';
	import { Dialog } from '#lib/components/base/dialog/index.js';
	import * as input from '#lib/components/ui/inputs/index.js';
	import { errorText } from '../format.js';
	import { g } from '../i18n/index.js';
	import { columnsOf, type PeriodInfo, type ScreenDef, type UploadPreview, type UploadSheets } from '../sheets/types.js';
	import { readWorkbook, WorkbookError } from '../sheets/workbook.js';

	/** Dosya seçilir, denetlenir, sonuç gösterilir; kullanıcı onaylayınca kaydedilir. Hatalı satır varsa hiçbiri kaydedilmez. */
	type Props = {
		screen: ScreenDef;
		period: PeriodInfo | null;
		preview: (sheets: UploadSheets) => Promise<UploadPreview>;
		apply: (sheets: UploadSheets) => Promise<UploadPreview>;
		onDone: (count: number) => void;
	};
	const { screen, period, preview, apply, onDone }: Props = $props();

	let dialog = $state<ReturnType<typeof Dialog>>();
	let picker = $state<HTMLInputElement>();
	let name = $state('');
	let sheets: UploadSheets = {};
	let ignored = $state<string[]>([]);
	let result = $state<UploadPreview>();
	let failure = $state('');
	let busy = $state(false);
	const SHOWN = 200;
	const total = $derived(result?.sheets.reduce((a, s) => a + s.create + s.update, 0) ?? 0);

	/** Önceki dosyanın işi sürüyorsa yenisi seçilmez, pencere yeniden açılır: önizleme her zaman kaydedilecek dosyanındır */
	export const pick = () => (busy ? void dialog?.show() : picker?.click());

	const sheetName = (key: string) => screen.sheets.find((s) => s.key === key)!.name;
	const columnName = (sheet: string, key: string) =>
		columnsOf(
			screen.sheets.find((s) => s.key === sheet)!,
			period
		).find((c) => c.key === key)?.header;

	const run = async (work: () => Promise<UploadPreview>) => {
		busy = true;
		failure = '';
		try {
			return (result = await work());
		} catch (err) {
			failure = err instanceof WorkbookError ? g(err.message, err.params) : err instanceof Error && !isHttpError(err) ? err.message : errorText(err);
		} finally {
			busy = false;
		}
	};
	const choose = async () => {
		const file = picker?.files?.[0];
		if (!file || busy) return;
		picker!.value = '';
		name = file.name;
		result = undefined;
		ignored = [];
		void dialog?.show();
		await run(async () => {
			const skipped: string[] = [];
			sheets = await readWorkbook(file, screen.sheets, period, skipped);
			ignored = skipped;
			return preview(sheets);
		});
	};
	const confirmUpload = async () => {
		const done = await run(() => apply(sheets));
		if (!done || done.errors.length) return;
		dialog?.hide(true);
		onDone(total);
	};
</script>

<input bind:this={picker} type="file" accept=".xlsx" class="sr-only" tabindex={-1} aria-hidden="true" onchange={choose} data-testid="upload-input" />

<Dialog bind:this={dialog} class="bg-canvas text-fg border-line m-auto w-3xl max-w-[95vw] rounded-xl border p-0" aria-label={g('Dosyadan yükle')}>
	<div class="flex max-h-[85vh] flex-col">
		<header class="border-line border-b p-4">
			<h2 class="font-semibold">{g('Dosyadan yükle')}</h2>
			<p class="text-fg-subtle truncate text-sm">{name}</p>
		</header>
		<div class="min-h-32 flex-1 overflow-y-auto p-4 text-sm">
			{#if busy}<p role="status">{t('loading')}</p>{/if}
			{#if failure}<p class="text-danger-text" role="alert">{failure}</p>{/if}
			{#if result}
				<table class="w-full" data-testid="upload-summary">
					<thead class="text-fg-muted text-left">
						<tr>
							<th class="py-1">{g('Sayfa')}</th><th class="text-right">{g('Yeni')}</th><th class="text-right">{g('Güncellenecek')}</th><th class="text-right">
								{g('Aynı')}
							</th>
						</tr>
					</thead>
					<tbody>
						{#each result.sheets as s (s.key)}
							<tr class="border-line border-t">
								<td class="py-1">{g(sheetName(s.key))}</td><td class="text-right">{s.create}</td><td class="text-right">{s.update}</td><td class="text-right">
									{s.same}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
				{#if ignored.length}<p class="text-warning-text mt-2">
						{g('Tanınmayan ya da dönem dışında kalan sütunlar okunmadı: {names}', { names: ignored.join(', ') })}
					</p>{/if}
				{#each result.notices as n, i (i)}<p class="text-warning-text mt-2">{g(n.message, n.params)}</p>{/each}
				{#if result.errors.length}
					<h3 class="text-danger-text mt-4 font-semibold">
						{g('{count} hata var. Düzeltip yeniden yükleyin; hiçbir satır kaydedilmedi.', { count: result.errors.length })}
					</h3>
					<ul class="mt-2 flex flex-col gap-1" data-testid="upload-errors">
						{#each result.errors.slice(0, SHOWN) as e, i (i)}
							<li>
								<span class="text-fg-muted">
									{g(sheetName(e.sheet))}, {g('satır {line}', { line: e.line })}{columnName(e.sheet, e.column) ? `, ${g(columnName(e.sheet, e.column)!)}` : ''}:
								</span>
								{g(e.message, e.params)}
							</li>
						{/each}
						{#if result.errors.length > SHOWN}<li>{g('İlk {count} hata gösteriliyor.', { count: SHOWN })}</li>{/if}
					</ul>
				{:else if total === 0}<p class="mt-3">{g('Değişiklik yok.')}</p>{/if}
			{/if}
		</div>
		<footer class="border-line flex justify-end gap-2 border-t p-4">
			<input.Button variant="ghost" color="neutral" label={t('close')} onclick={() => dialog?.hide(false)} />
			<input.Button label={g('Kaydet')} disabled={!result || result.errors.length > 0 || total === 0} loading={busy} onclick={confirmUpload} />
		</footer>
	</div>
</Dialog>

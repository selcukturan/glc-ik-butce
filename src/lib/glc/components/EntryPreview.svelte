<script lang="ts">
	import * as input from '#lib/components/ui/inputs/index.js';
	import { errorText, kurus, plain } from '../format.js';
	import { g } from '../i18n/index.js';
	import { previewRow } from '../remotes/sheet.remote.js';
	import { monthLabel, type Row, type RowError } from '../sheets/types.js';

	/** Girişin dağılımı: kim ne kadar alır, kim neden hariç kalır. Hiçbir şey kaydedilmez. */
	type Props = { screen: string; sheet: string; versionId: number; id: string | null; cells: () => Row; onErrors: (errors: RowError[]) => void };
	const { screen, sheet, versionId, id, cells, onErrors }: Props = $props();
	const REASONS: Record<string, string> = {
		excluded: 'Bu girişte hariç tutuldu',
		closed: 'Görev tipi bu ödemeye kapalı',
		work_type: 'Çalışma şekli toplu fazla mesaiye girmiyor',
		other_entry: 'Kendi girişi var, o geçerli',
		inactive: 'O ay çalışmıyor ya da ücreti yok'
	};
	let result = $state<Awaited<ReturnType<typeof previewRow>>>();
	let failure = $state('');
	let busy = $state(false);

	const run = async () => {
		busy = true;
		failure = '';
		result = undefined;
		try {
			const r = await previewRow({ screen, row: { versionId, sheet, id, cells: cells() } });
			if (r.errors.length) onErrors(r.errors);
			else result = r;
		} catch (err) {
			failure = errorText(err);
		} finally {
			busy = false;
		}
	};
	const show = (value: number) => (result?.hours ? g('{hours} saat', { hours: plain(value / 100) }) : kurus(value));
</script>

<div class="border-line mt-3 border-t pt-3 text-sm" data-testid="entry-preview">
	<input.Button variant="light" color="neutral" label={g('Kime ne kadar yazılacak?')} loading={busy} onclick={run} />
	{#if failure}<p class="text-danger-text mt-2" role="alert">{failure}</p>{/if}
	{#if result?.included}
		<p class="text-fg mt-2 font-medium">
			{g('{month}: {count} kişi, toplam {total}', { month: monthLabel(result.month!), count: result.includedCount!, total: show(result.total!) })}
		</p>
		<p class="text-fg-subtle text-xs">{g('İlk ayın zamlı, tam ay tutarıdır; eksik çalışılan ayda azalır.')}</p>
		<ul class="mt-1 max-h-60 overflow-y-auto">
			{#each result.included as p, i (i)}<li class="flex justify-between gap-3">
					<span class="truncate">{p.name}</span><span class="tabular-nums">{show(p.value)}</span>
				</li>{/each}
			{#if result.includedCount! > result.included.length}<li>{g('ve {count} kayıt daha', { count: result.includedCount! - result.included.length })}</li>{/if}
		</ul>
		{#if result.excludedCount}
			<details class="mt-2">
				<summary class="text-warning-text cursor-pointer">{g('Hariç kalan: {count} kişi', { count: result.excludedCount })}</summary>
				<ul class="mt-1 max-h-60 overflow-y-auto">
					{#each result.excluded! as p, i (i)}<li class="flex justify-between gap-3">
							<span class="truncate">{p.name}</span><span class="text-fg-muted">{g(REASONS[p.reason])}</span>
						</li>{/each}
				</ul>
			</details>
		{/if}
	{/if}
</div>

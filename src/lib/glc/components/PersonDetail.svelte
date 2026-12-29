<script lang="ts">
	import { errorText, kurus, plain } from '../format.js';
	import { g } from '../i18n/index.js';
	import { getPersonDetail } from '../remotes/reports.remote.js';
	import { ruleText } from '../reports/rule-text.js';
	import { monthLabel } from '../sheets/types.js';

	// Kişinin bir yılı: her ayın satırları, tutarı belirleyen kural ve SGK tavanını aşan kısmın devri
	const { versionId, personId, year }: { versionId: number; personId: number; year: number } = $props();
	const query = $derived(getPersonDetail({ versionId, personId, year }));
	const data = $derived(query.current);
	const months = $derived([...new Set((data?.lines ?? []).map((l) => l.month))]);
</script>

<div class="overflow-y-auto p-4 text-sm" data-testid="person-detail">
	{#if query.error}
		<p class="text-danger-text">{errorText(query.error)}</p>
	{:else if data}
		<h3 class="text-fg text-base font-semibold">{data.code} · {data.name}</h3>
		{#each months as month, i (month)}
			{const lines = $derived(data.lines.filter((l) => l.month === month))}
			{const info = $derived(data.months.find((m) => m.month === month))}
			<details class="border-line mt-2 border-t pt-2" open={i === 0}>
				<summary class="flex cursor-pointer justify-between gap-4 font-medium">
					<span>{monthLabel(month)}</span><span class="tabular-nums">{kurus(lines.reduce((a, l) => a + l.amount, 0))}</span>
				</summary>
				{#if info}
					<p class="text-fg-subtle mt-1">
						{g('{days} gün · SGK matrahı {base}', { days: plain(info.days), base: kurus(info.sgkBase) })}
						{#if info.carryNew > 0}· {g('sonraki aylara devreden {amount}', { amount: kurus(info.carryNew) })}{/if}
						{#if info.carryUsed > 0}· {g('önceki aydan kullanılan {amount}', { amount: kurus(info.carryUsed) })}{/if}
					</p>
				{/if}
				<ul>
					{#each lines as l, n (n)}
						<li class="mt-1.5">
							<div class="flex justify-between gap-4"><span>{l.item}</span><span class="tabular-nums">{kurus(l.amount)}</span></div>
							<p class="text-fg-subtle text-xs">{l.center} · {l.account || '—'} / {l.budget || '—'} · {ruleText(l.rule)}</p>
						</li>
					{/each}
				</ul>
			</details>
		{/each}
	{/if}
</div>

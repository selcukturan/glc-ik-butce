<script lang="ts">
	import type { Snippet } from 'svelte';

	/** Etiketli form alanı; `box` girdiyi çerçeveye alır */
	const { label, for: id, note, box = true, children }: { label: string; for?: string; note?: string; box?: boolean; children: Snippet } = $props();
</script>

<div class="flex flex-col gap-1.5 py-2">
	<label class="text-fg-muted text-[13px] leading-4 font-medium" for={id}>{label}</label>
	<div class={['flex min-h-9 flex-col justify-center', box && 'slc-field rounded-lg']}>{@render children()}</div>
	{#if note}<p class="text-fg-subtle text-xs">{note}</p>{/if}
</div>

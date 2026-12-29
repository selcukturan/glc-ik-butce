<script lang="ts">
	import { can } from '#lib/app/acl/access.js';
	import { getMyAccess } from '#lib/remotes/acl.remote.js';
	import SheetScreen from '#lib/glc/components/SheetScreen.svelte';
	import { g } from '#lib/glc/i18n/index.js';
	import { applyLegal, getLegalYears } from '#lib/glc/remotes/starter.remote.js';

	const SCREEN = 'butce.parametre.yasal';
	const years = getLegalYears();
	const access = $derived(getMyAccess().current?.access ?? {});
</script>

<SheetScreen screen={SCREEN}>
	{#snippet actions(work)}
		{#if can(access, SCREEN, 'create') && can(access, SCREEN, 'update')}
			{#each years.current ?? [] as year (year)}
				<button
					type="button"
					class="slc-btn-outline h-9 px-3"
					disabled={work.busy}
					onclick={() => work.run(() => applyLegal(year), g('{year} paketi yüklendi', { year }))}
				>
					{g('{year} paketi', { year })}
				</button>
			{/each}
		{/if}
	{/snippet}
</SheetScreen>

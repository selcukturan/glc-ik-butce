<script lang="ts" module>
	import { g } from '../i18n/index.js';

	export type VersionLike = { period: string; scenario: string; no: number; status: string; stale: boolean };
	export const STATUS: Record<string, string> = { draft: 'Taslak', prepared: 'Onay bekliyor', published: 'Yayında', archived: 'Arşiv' };
</script>

<script lang="ts">
	// Üzerinde çalışılan bütçe, senaryo, versiyon ve durumu. Versiyon "Bütçe dönemi" ekranında seçilir.
	const { version, showStale = false }: { version: VersionLike | null; showStale?: boolean } = $props();
	const tone = $derived(
		version?.status === 'published'
			? 'text-success-text'
			: version?.status === 'prepared'
				? 'text-warning-text'
				: version?.status === 'archived'
					? 'text-fg-subtle'
					: 'text-accent-text'
	);
</script>

{#if version}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
	<a href="/app/butce/yonetim/donem" class="border-line hover:bg-hover flex min-w-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm" data-testid="version-bar">
		<span class="text-fg truncate font-medium">{version.period}</span>
		<span class="text-fg-subtle">/</span>
		<span class="truncate">{version.scenario}</span>
		<span class="text-fg-subtle">/</span>
		<span>v{version.no}</span>
		<span class={['font-medium', tone]}>{g(STATUS[version.status])}</span>
		{#if showStale && version.stale && version.status === 'draft'}<span class="text-warning-text">· {g('Hesap güncel değil')}</span>{/if}
	</a>
{/if}

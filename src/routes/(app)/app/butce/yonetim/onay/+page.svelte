<script lang="ts">
	import { can } from '#lib/app/acl/access.js';
	import { getSelectedLang, t } from '#lib/app/localization/index.js';
	import { Dialog } from '#lib/components/base/dialog/index.js';
	import { Page } from '#lib/components/templates/index.js';
	import { confirm } from '#lib/components/ui/confirm/index.js';
	import * as input from '#lib/components/ui/inputs/index.js';
	import { createToaster, Toasts } from '#lib/components/ui/toast/index.js';
	import { getMyAccess } from '#lib/remotes/acl.remote.js';
	import { Work } from '#lib/glc/actions.svelte.js';
	import Field from '#lib/glc/components/Field.svelte';
	import { STATUS } from '#lib/glc/components/VersionBar.svelte';
	import { errorText } from '#lib/glc/format.js';
	import { g } from '#lib/glc/i18n/index.js';
	import { getApprovals, publish, reject } from '#lib/glc/remotes/calc.remote.js';

	const RESOURCE = 'butce.yonetim.onay';
	const toaster = createToaster({ name: 'approval-toaster' });
	const work = new Work(toaster);
	const query = getApprovals();
	const rows = $derived(query.current ?? []);
	const waiting = $derived(rows.filter((r) => r.status === 'prepared'));
	const done = $derived(rows.filter((r) => r.status !== 'prepared'));

	let dialog = $state<ReturnType<typeof Dialog>>();
	let target = $state(0);
	let reason = $state('');

	const label = (r: (typeof rows)[number]) => `${r.period} / ${r.scenario} / v${r.no}`;
	const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(getSelectedLang()) : '');
	const approve = async (r: (typeof rows)[number]) => {
		if (
			await confirm({
				message: g('{name} yayına alınsın mı? Versiyon kalıcı olarak kilitlenir, yayındaki eski versiyon arşive geçer.', { name: label(r) }),
				yes: g('Yayına al'),
				no: t('close')
			})
		)
			await work.run(() => publish(r.id), g('Versiyon yayında'));
	};
	const openReject = (id: number) => {
		target = id;
		reason = '';
		void dialog?.show();
	};
	const send = async (e: SubmitEvent) => {
		e.preventDefault();
		if (await work.run(() => reject({ versionId: target, reason }), g('Versiyon taslağa döndü'))) dialog?.hide(true);
	};

	await getMyAccess();
	const access = $derived(getMyAccess().current?.access ?? {});
	const editable = $derived(can(access, RESOURCE, 'update'));
</script>

{#snippet reportLink(id: number)}
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
	{#if can(access, 'butce.rapor.rapor', 'list')}<a class="slc-btn-ghost h-8 px-2" href="/app/butce/rapor/rapor?versiyon={id}&rapor=compare">{g('Karşılaştır')}</a>{/if}
{/snippet}

<Toasts toasterName="approval-toaster" />

<Page>
	<Page.Header><Page.Header.Title /></Page.Header>
	<Page.Main>
		{#if query.error}
			<Page.Main.Empty title={t('error')} description={errorText(query.error)} />
		{:else if query.current && rows.length === 0}
			<Page.Main.Empty icon="info" title={g('Onay bekleyen versiyon yok')} description={g('Hazırlayan, "Hesaplama" ekranından versiyonu onaya gönderir.')} />
		{:else}
			<div class="mx-auto flex w-4xl max-w-full flex-col gap-4 p-4 text-sm">
				{#each waiting as r (r.id)}
					<section class="slc-card flex flex-wrap items-center gap-3 p-4" data-testid="waiting">
						<div class="min-w-0 flex-1">
							<h2 class="text-fg text-base font-semibold">{label(r)}</h2>
							<p class="text-fg-muted">{g('Birinci onay: {date}', { date: date(r.preparedAt) })}{r.note ? ` · ${r.note}` : ''}</p>
							{#if r.blocked === 'scope'}<p class="text-warning-text">{g('Onay için veri kapsamınız "Bütün veriler" olmalı.')}</p>
							{:else if r.blocked}<p class="text-warning-text">{g('Birinci onayı siz verdiniz; yayın onayını başka biri vermeli.')}</p>{/if}
						</div>
						{@render reportLink(r.id)}
						{#if editable}
							<button type="button" class="slc-btn-outline h-9 px-3" disabled={work.busy || r.blocked === 'scope'} onclick={() => openReject(r.id)}>
								{g('Geri gönder')}
							</button>
							<button type="button" class="slc-btn-primary h-9 px-3" disabled={work.busy || r.blocked !== null} onclick={() => approve(r)}>{g('Yayına al')}</button>
						{/if}
					</section>
				{/each}
				{#if done.length}
					<section class="slc-card p-4">
						<h2 class="text-fg font-semibold">{g('Yayın ve arşiv')}</h2>
						<ul>
							{#each done as r (r.id)}
								<li class="border-line mt-2 flex flex-wrap items-center gap-3 border-t pt-2">
									<span class="text-fg font-medium">{label(r)}</span>
									<span class={r.status === 'published' ? 'text-success-text' : 'text-fg-subtle'}>{g(STATUS[r.status])}</span>
									<span class="text-fg-muted">{date(r.publishedAt)}</span>
									<span class="ml-auto">{@render reportLink(r.id)}</span>
								</li>
							{/each}
						</ul>
					</section>
				{/if}
			</div>
		{/if}
	</Page.Main>
</Page>

<Dialog bind:this={dialog} class="bg-canvas text-fg border-line m-auto w-lg max-w-[95vw] rounded-xl border p-0" aria-label={g('Geri gönder')}>
	<form class="p-4" onsubmit={send}>
		<h2 class="font-semibold">{g('Geri gönder')}</h2>
		<Field label={g('Gerekçe')} for="reject-reason">
			<input.Textarea id="reject-reason" status="with-field" size="sm" required maxlength={500} rows={4} bind:value={reason} />
		</Field>
		<div class="flex justify-end gap-2">
			<input.Button variant="ghost" color="neutral" label={t('close')} onclick={() => dialog?.hide(false)} />
			<input.Button type="submit" label={g('Geri gönder')} disabled={!reason.trim()} loading={work.busy} />
		</div>
	</form>
</Dialog>

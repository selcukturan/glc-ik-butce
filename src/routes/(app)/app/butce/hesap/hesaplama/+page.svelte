<script lang="ts">
	import { can } from '#lib/app/acl/access.js';
	import { t } from '#lib/app/localization/index.js';
	import { Icon } from '#lib/components/icons/index.js';
	import { Page } from '#lib/components/templates/index.js';
	import { confirm } from '#lib/components/ui/confirm/index.js';
	import * as input from '#lib/components/ui/inputs/index.js';
	import { createToaster, Toasts } from '#lib/components/ui/toast/index.js';
	import { getMyAccess } from '#lib/remotes/acl.remote.js';
	import { Work } from '#lib/glc/actions.svelte.js';
	import VersionBar from '#lib/glc/components/VersionBar.svelte';
	import { errorText, kurus, plain } from '#lib/glc/format.js';
	import { g } from '#lib/glc/i18n/index.js';
	import { calculate, getCalculation, limitOvertime, prepare } from '#lib/glc/remotes/calc.remote.js';
	import { WARNINGS } from '#lib/glc/reports/warnings.js';
	import { monthLabel } from '#lib/glc/sheets/types.js';

	const RESOURCE = 'butce.hesap.hesaplama';
	const toaster = createToaster({ name: 'calc-toaster' });
	const work = new Work(toaster);
	const query = getCalculation();
	const data = $derived(query.current);
	const running = $derived(data?.run?.status === 'running');
	const SHOWN = 100;

	// Hesap sürerken durum saniyede bir tazelenir
	$effect(() => {
		if (!running) return;
		const timer = setInterval(() => void query.refresh(), 1_000);
		return () => clearInterval(timer);
	});

	const groups = $derived.by(() => {
		const out: Record<string, NonNullable<typeof data>['warnings']> = {};
		for (const w of data?.warnings ?? []) (out[w.code] ??= []).push(w);
		return Object.entries(out);
	});
	const overtime = $derived(data?.warnings.filter((w) => w.code === 'yearly_overtime').length ?? 0);
	const runError = $derived.by(() => {
		const error = data?.run?.error;
		if (!error) return '';
		if (!error.startsWith('{')) return g(error);
		const { message, params } = JSON.parse(error) as { message: string; params?: Record<string, string> };
		return g(message, params);
	});
	const describe = (w: NonNullable<typeof data>['warnings'][number]) =>
		[
			w.person,
			w.entry,
			w.name && g(w.name),
			w.year,
			w.month && monthLabel(w.month),
			w.value !== undefined && (w.code === 'yearly_overtime' ? g('{hours} saat', { hours: plain(w.value / 100) }) : w.code === 'no_match' ? '' : `${kurus(w.value)} TL`)
		]
			.filter(Boolean)
			.join(' · ');
	const approve = async () => {
		if (await confirm({ message: g('Girdiler kilitlenecek ve versiyon yayın onayına gönderilecek. Devam edilsin mi?'), yes: g('Onaya gönder'), no: t('close') }))
			await work.run(() => prepare(), g('Versiyon yayın onayına gönderildi'));
	};

	await getMyAccess();
	const access = $derived(getMyAccess().current?.access ?? {});
	const draft = $derived(data?.version.status === 'draft');
</script>

<Toasts toasterName="calc-toaster" />

<Page>
	<Page.Header>
		<Page.Header.Title><VersionBar version={data?.version ?? null} /></Page.Header.Title>
	</Page.Header>
	<Page.Main>
		{#if query.error}
			<Page.Main.Empty title={t('error')} description={errorText(query.error)} />
		{:else if data === null}
			<Page.Main.Empty icon="info" title={g('Versiyon seçilmedi')} description={g('Önce "Bütçe dönemi" ekranından bir versiyon seçin.')} />
		{:else if data && !data.hasScope}
			<Page.Main.Empty
				icon="info"
				title={g('Veri kapsamınız yok')}
				description={g('Yöneticiniz "Veri kapsamı" ekranından size şirket ya da maliyet merkezi vermelidir.')}
			/>
		{:else if data}
			<div class="mx-auto flex w-5xl max-w-full flex-col gap-4 p-4 text-sm">
				<section class="slc-card flex flex-wrap items-center gap-4 p-4" data-testid="calc">
					<div class="min-w-0 flex-1" role="status">
						{#if running}
							<p class="text-fg font-medium">
								{data.people === null
									? g('Hesaplanıyor: %{percent}', { percent: data.run!.progress })
									: g('Hesaplanıyor: {done} / {total} kişi', { done: data.run!.progress, total: data.run!.total })}
							</p>
							<progress class="mt-2 w-full" max={Math.max(1, data.run!.total)} value={data.run!.progress}></progress>
						{:else if !data.run}
							<p class="text-fg font-medium">{g('Henüz hesaplanmadı')}</p>
							{#if data.people !== null}<p class="text-fg-muted">{g('{count} kişi hesaplanacak.', { count: data.people })}</p>{/if}
						{:else if data.run.status === 'failed'}
							<p class="text-danger-text font-medium">{g('Hesap tamamlanamadı')}</p>
							<p>{runError}</p>
						{:else}
							<p class={['font-medium', data.version.stale && draft ? 'text-warning-text' : 'text-success-text']}>
								{data.version.stale && draft ? g('Hesap güncel değil: sonra girdi değişti') : g('Hesap güncel')}
							</p>
							{#if data.people !== null}
								<p class="text-fg-muted">
									{g('{people} kişi, {lines} satır, {seconds} saniye', {
										people: plain(data.run.total),
										lines: plain(data.run.lineCount ?? 0),
										seconds: Math.max(1, Math.round((Date.parse(data.run.finishedAt!) - Date.parse(data.run.startedAt)) / 1000))
									})}
								</p>
							{/if}
						{/if}
					</div>
					{#if draft && can(access, RESOURCE, 'create')}
						<button type="button" class="slc-btn-primary h-9 px-4" disabled={running || work.busy || data.empty} onclick={() => work.run(() => calculate())}>
							<Icon name={running ? 'loader' : 'refresh'} size={16} class={running ? 'animate-spin' : ''} />{g('Hesapla')}
						</button>
					{/if}
				</section>

				{#if data.totals.length && !running}
					<section class="slc-card p-4">
						<h2 class="text-fg font-semibold">{g('Yıllık toplamlar')}</h2>
						<dl class="mt-2 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
							{#each data.totals as x (x.year)}
								<div>
									<dt class="text-fg-subtle">{x.year}</dt>
									<dd class="text-fg font-medium tabular-nums">{kurus(x.amount)}</dd>
								</div>
							{/each}
						</dl>
						<p class="text-fg-subtle mt-2">{g('İlk yıl yalnızca hesaplanan ayları içerir. Tutarlar TL’dir.')}</p>
					</section>
				{/if}

				{#if draft}
					<section class="slc-card p-4" data-testid="blockers">
						<div class="flex flex-wrap items-center gap-4">
							<h2 class="text-fg flex-1 font-semibold">{g('Birinci onay')}</h2>
							{#if can(access, RESOURCE, 'update')}
								<button type="button" class="slc-btn-outline h-9 px-3" disabled={data.blockers.length > 0 || !data.fullScope || work.busy} onclick={approve}>
									<Icon name="check" size={16} />{g('Onaya gönder')}
								</button>
							{/if}
						</div>
						{#if !data.fullScope}<p class="text-warning-text mt-1">{g('Onay için veri kapsamınız "Bütün veriler" olmalı.')}</p>{/if}
						{#if data.blockers.length}
							<p class="text-fg-muted mt-1">{g('Onaya göndermeden önce giderilmesi gerekenler:')}</p>
							<ul class="mt-1 list-disc pl-5">
								{#each data.blockers as b (b.message)}
									<li>
										<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
										{#if b.href}<a class="text-accent-text hover:underline" href={b.href}>{g(b.message, b.params)}</a>{:else}{g(b.message, b.params)}{/if}
									</li>
								{/each}
							</ul>
						{:else}<p class="text-success-text mt-1">{g('Eksik yok, versiyon onaya gönderilebilir.')}</p>{/if}
					</section>
				{/if}

				{#if draft && (overtime > 0 || data.version.limitYearlyOvertime)}
					<section class="slc-card flex flex-wrap items-center gap-4 p-4">
						<p class="min-w-0 flex-1">
							{g('Yıllık fazla mesai sınırını aşan {count} kişi var. İsterseniz hafta içi saatleri sınıra indirilir, aşan saat 12 aya bölünerek düşülür.', {
								count: overtime
							})}
						</p>
						<input.Bool
							value={data.version.limitYearlyOvertime}
							text={g('Sınıra indir')}
							disabled={work.busy || running || !can(access, RESOURCE, 'create')}
							onValueChange={(a) => !a.initial && work.run(() => limitOvertime(a.value), g('Kaydedildi, yeniden hesaplayın'))}
						/>
					</section>
				{/if}

				{#if groups.length && !running}
					<section class="slc-card p-4" data-testid="warnings">
						<h2 class="text-fg font-semibold">{g('Uyarılar')}</h2>
						{#each groups as [code, list] (code)}
							<details class="border-line mt-2 border-t pt-2">
								<summary class="cursor-pointer">{g(WARNINGS[code] ?? code)} <span class="text-fg-subtle">({list.length})</span></summary>
								<ul class="text-fg-muted mt-1 pl-5">
									{#each list.slice(0, SHOWN) as w, i (i)}<li>{describe(w)}</li>{/each}
									{#if list.length > SHOWN}<li>{g('ve {count} kayıt daha', { count: list.length - SHOWN })}</li>{/if}
								</ul>
							</details>
						{/each}
					</section>
				{/if}
			</div>
		{/if}
	</Page.Main>
</Page>

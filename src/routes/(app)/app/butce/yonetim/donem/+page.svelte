<script lang="ts">
	import { can } from '#lib/app/acl/access.js';
	import { t } from '#lib/app/localization/index.js';
	import { DrawerFormContent, Page } from '#lib/components/templates/index.js';
	import { Icon } from '#lib/components/icons/index.js';
	import { confirm } from '#lib/components/ui/confirm/index.js';
	import { createHashDrawer, Drawer } from '#lib/components/ui/drawer/index.js';
	import * as input from '#lib/components/ui/inputs/index.js';
	import { createToaster, Toasts } from '#lib/components/ui/toast/index.js';
	import { getMyAccess } from '#lib/remotes/acl.remote.js';
	import { Work } from '#lib/glc/actions.svelte.js';
	import Field from '#lib/glc/components/Field.svelte';
	import { STATUS } from '#lib/glc/components/VersionBar.svelte';
	import { addMonths } from '#lib/glc/engine/month.js';
	import { errorText } from '#lib/glc/format.js';
	import { g } from '#lib/glc/i18n/index.js';
	import { addPeriod, addScenario, addVersion, changePeriod, chooseVersion, getPeriods, removeVersion } from '#lib/glc/remotes/periods.remote.js';
	import { applySample, applyStarter, getStarterState } from '#lib/glc/remotes/starter.remote.js';
	import { monthLabel, parseMonth } from '#lib/glc/sheets/types.js';

	const RESOURCE = 'butce.yonetim.donem';
	const toaster = createToaster({ name: 'period-toaster' });
	const work = new Work(toaster);
	const drawer = createHashDrawer({ noIdCommands: ['period'] });
	const uid = $props.id();

	const query = getPeriods();
	const periods = $derived(query.current?.periods ?? []);
	const versions = $derived(
		periods.flatMap((p) => p.scenarios.flatMap((s) => s.versions.map((v) => ({ value: String(v.id), label: `${p.name} / ${s.name} / v${v.no}`, scenarioId: s.id }))))
	);

	// Çekmece yenilemeyle ya da bağlantıyla da açılır: alanlar düğmeden değil, açık olan kayıttan dolar
	const year = new Date().getFullYear();
	const period = $derived(drawer.cmd === 'period' ? periods.find((p) => String(p.id) === drawer.id) : undefined);
	let name = $derived(drawer.cmd === 'period' ? (period?.name ?? String(year + 1)) : '');
	let lastPayroll = $derived(monthLabel(period?.lastPayrollMonth ?? year * 100 + 8));
	let first = $derived(monthLabel(period?.firstMonth ?? year * 100 + 9));
	let last = $derived(monthLabel(period?.lastMonth ?? (year + 1) * 100 + 12));
	// Yeni versiyon, senaryonun son versiyonundan kopyalanır
	let copyFrom = $derived((drawer.cmd === 'version' && versions.find((v) => String(v.scenarioId) === drawer.id)?.value) || '');
	const gap = $derived.by(() => {
		const a = parseMonth(lastPayroll);
		const b = parseMonth(first);
		return a !== null && b !== null && a < b && addMonths(a, 1) !== b;
	});

	const submit = async (e: SubmitEvent) => {
		e.preventDefault();
		const id = Number(drawer.id);
		const copy = copyFrom ? Number(copyFrom) : null;
		const done = await work.run(async () => {
			if (drawer.cmd === 'scenario') return addScenario({ periodId: id, name, copyFrom: copy });
			if (drawer.cmd === 'version') return addVersion({ scenarioId: id, note: name.trim() || null, copyFrom: copy });
			const values = { name, lastPayrollMonth: parseMonth(lastPayroll) ?? 0, firstMonth: parseMonth(first) ?? 0, lastMonth: parseMonth(last) ?? 0 };
			return id ? changePeriod({ id, ...values }) : addPeriod(values);
		}, t('toast_saved_title'));
		if (done) drawer.closeClean();
	};
	const remove = async (id: number, label: string) => {
		if (await confirm({ message: g('{name} bütün girdileri ve sonuçlarıyla silinsin mi?', { name: label }), yes: t('delete'), no: t('close'), danger: true }))
			await work.run(() => removeVersion(id), g('Silindi'));
	};
	const titles: Record<string, string> = { period: 'Bütçe dönemi', scenario: 'Yeni senaryo', version: 'Yeni versiyon' };

	await getMyAccess();
	const access = $derived(getMyAccess().current?.access ?? {});
	const starter = $derived(can(access, 'butce.tanim.odeme_turu', 'create') && can(access, 'butce.parametre.yasal', 'create') ? getStarterState() : undefined);
	const allow = $derived({
		create: can(access, RESOURCE, 'create'),
		update: can(access, RESOURCE, 'update'),
		delete: can(access, RESOURCE, 'delete') && Boolean(query.current?.canDelete)
	});
</script>

<Toasts toasterName="period-toaster" />

<Page>
	<Page.Header>
		<Page.Header.Title description={g('Senaryo ve versiyon burada açılır. Seçtiğiniz versiyon bütün ekranlarda geçerlidir.')}>
			{#if allow.create}<button type="button" class="slc-btn-primary h-9 px-3" onclick={() => drawer.show('period')}>
					<Icon name="plus" size={16} />{g('Yeni dönem')}
				</button>{/if}
		</Page.Header.Title>
	</Page.Header>
	<Page.Main>
		{#if starter?.current}
			<div class="slc-card m-4 flex flex-wrap items-center gap-3 p-4" data-testid="starter">
				<div class="min-w-0 flex-1">
					<h2 class="text-fg font-semibold">{g('Başlangıç seti')}</h2>
					<p class="text-fg-muted text-sm">
						{g('Ödeme türleri, görev tipleri, örnek kodlar ve açıklanmış yasal tutarlar hazır gelir. Hepsini sonra değiştirebilirsiniz.')}
					</p>
				</div>
				<button type="button" class="slc-btn-outline h-9 px-3" disabled={work.busy} onclick={() => work.run(() => applyStarter('general'), g('Başlangıç seti yüklendi'))}>
					{g('Genel şirket')}
				</button>
				<button
					type="button"
					class="slc-btn-outline h-9 px-3"
					disabled={work.busy}
					onclick={() => work.run(() => applyStarter('production'), g('Başlangıç seti yüklendi'))}
				>
					{g('Üretim şirketi')}
				</button>
				{#if allow.create && periods.length === 0}
					<button type="button" class="slc-btn-ghost h-9 px-3" disabled={work.busy} onclick={() => work.run(() => applySample(), g('Örnek veri yüklendi'))}>
						{g('Örnek veriyle dene')}
					</button>
				{/if}
			</div>
		{/if}
		{#if query.error}
			<Page.Main.Empty title={t('error')} description={errorText(query.error)} />
		{:else if query.current && periods.length === 0}
			<Page.Main.Empty icon="info" title={g('Henüz bütçe dönemi yok')} description={g('İlk dönemi açın: son bordro ayı, ilk ve son hesaplama ayı seçilir.')} />
		{:else}
			<div class="mx-auto flex w-5xl max-w-full flex-col gap-4 p-4">
				{#each periods as p (p.id)}
					<section class="slc-card p-4" data-testid="period">
						<header class="flex flex-wrap items-center gap-3">
							<h2 class="text-fg text-base font-semibold">{p.name}</h2>
							<p class="text-fg-muted text-sm">
								{g('Son bordro {a}, hesaplama {b} ile {c} arası', { a: monthLabel(p.lastPayrollMonth), b: monthLabel(p.firstMonth), c: monthLabel(p.lastMonth) })}
							</p>
							<div class="ml-auto flex gap-2">
								{#if allow.update}<button type="button" class="slc-btn-ghost h-8 px-2" onclick={() => drawer.show('period', String(p.id))}>
										<Icon name="update" size={16} />{t('update')}
									</button>{/if}
								{#if allow.create}<button type="button" class="slc-btn-outline h-8 px-2" onclick={() => drawer.show('scenario', String(p.id))}>
										<Icon name="plus" size={16} />{g('Senaryo')}
									</button>{/if}
							</div>
						</header>
						{#each p.scenarios as s (s.id)}
							<div class="border-line mt-3 border-t pt-3">
								<div class="flex items-center gap-2">
									<h3 class="text-fg font-medium">{s.name}</h3>
									{#if allow.create}
										<button type="button" class="slc-btn-ghost h-7 px-2 text-sm" onclick={() => drawer.show('version', String(s.id))}>
											<Icon name="plus" size={14} />{g('Versiyon')}
										</button>
									{/if}
								</div>
								<ul class="mt-1">
									{#each s.versions as v (v.id)}
										{const active = $derived(query.current?.selected === v.id)}
										<li class={['flex flex-wrap items-center gap-3 rounded-lg px-2 py-1.5 text-sm', active && 'bg-subtle']} data-testid="version">
											<button
												type="button"
												class={[active ? 'slc-btn-soft' : 'slc-btn-outline', 'h-8 px-2']}
												disabled={active || work.busy}
												onclick={() => work.run(() => chooseVersion(v.id), g('Versiyon seçildi'))}
											>
												{#if active}<Icon name="check" size={16} />{/if}{active ? g('Seçili') : g('Seç')}
											</button>
											<span class="text-fg font-medium">v{v.no}</span>
											<span>{g(STATUS[v.status])}</span>
											{#if v.status === 'draft' && v.stale}<span class="text-warning-text">{g('Hesap güncel değil')}</span>{/if}
											{#if v.anonymizedAt}<span class="text-fg-subtle">{g('Kişilerden arındırıldı')}</span>{/if}
											{#if v.note}<span class="text-fg-muted">{v.note}</span>{/if}
											{#if v.rejectReason}<span class="text-danger-text">{g('Geri gönderildi: {reason}', { reason: v.rejectReason })}</span>{/if}
											{#if allow.delete && v.status === 'draft'}
												<button
													type="button"
													class="slc-icon-button text-danger-text ml-auto"
													aria-label={g('Sil: {name}', { name: `v${v.no}` })}
													onclick={() => remove(v.id, `${p.name} / ${s.name} / v${v.no}`)}
												>
													<Icon name="delete" size={16} />
												</button>
											{/if}
										</li>
									{/each}
								</ul>
							</div>
						{/each}
					</section>
				{/each}
			</div>
		{/if}
	</Page.Main>
	<Page.Drawer>
		<Drawer bind:this={drawer.ref} {@attach drawer.watch} onBeforeClose={drawer.beforeClose}>
			<DrawerFormContent>
				<DrawerFormContent.Header label={g(titles[drawer.cmd] ?? 'Bütçe dönemi')}>
					<input.Button icon="close" iconOnly label={t('close')} class="rounded-full!" variant="ghost" color="neutral" onclick={drawer.close} />
				</DrawerFormContent.Header>
				<form class="flex min-h-0 flex-1 flex-col" onsubmit={submit}>
					<div class="flex-1 overflow-y-auto p-4">
						<Field label={g(drawer.cmd === 'version' ? 'Not' : 'Ad')} for="{uid}-name">
							<input.Text id="{uid}-name" status="with-field" size="sm" maxlength={100} required={drawer.cmd !== 'version'} bind:value={name} />
						</Field>
						{#if drawer.cmd === 'period'}
							<Field label={g('Son bordro ayı')} for="{uid}-pay" note={g('Bordro icmalinin ait olduğu ay, aa.yyyy.')}>
								<input.Text id="{uid}-pay" status="with-field" size="sm" required bind:value={lastPayroll} />
							</Field>
							<Field label={g('İlk hesaplama ayı')} for="{uid}-first" note={g('Ayrıntılı bordronun başladığı ay.')}>
								<input.Text id="{uid}-first" status="with-field" size="sm" required bind:value={first} />
							</Field>
							<Field label={g('Son hesaplama ayı')} for="{uid}-last" note={g('Bütçe yılı, bu ayla biten 12 aydır.')}>
								<input.Text id="{uid}-last" status="with-field" size="sm" required bind:value={last} />
							</Field>
							{#if gap}
								<p class="text-warning-text text-sm" role="status">
									{g('İlk hesaplama ayı, son bordro ayından hemen sonra gelmiyor. Aradaki ayların vergi matrahı hesaba girmez.')}
								</p>
							{/if}
						{:else}
							<Field label={g('Girdileri kopyalanacak versiyon')} note={g('Boş bırakılırsa versiyon boş açılır.')}>
								<input.Select status="with-field" size="sm" aria-label={g('Girdileri kopyalanacak versiyon')} options={versions} bind:value={copyFrom} />
							</Field>
						{/if}
					</div>
					<div class="border-line flex justify-between border-t p-4">
						<input.Button variant="ghost" color="neutral" label={t('close')} onclick={drawer.close} />
						<input.Button type="submit" label={g('Kaydet')} loading={work.busy} />
					</div>
				</form>
			</DrawerFormContent>
		</Drawer>
	</Page.Drawer>
</Page>

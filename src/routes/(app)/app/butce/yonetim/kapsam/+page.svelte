<script lang="ts">
	import { can } from '#lib/app/acl/access.js';
	import { t } from '#lib/app/localization/index.js';
	import { DrawerFormContent, Page } from '#lib/components/templates/index.js';
	import { createHashDrawer, Drawer } from '#lib/components/ui/drawer/index.js';
	import { confirm } from '#lib/components/ui/confirm/index.js';
	import * as input from '#lib/components/ui/inputs/index.js';
	import { createToaster, Toasts } from '#lib/components/ui/toast/index.js';
	import { getMyAccess } from '#lib/remotes/acl.remote.js';
	import { Work } from '#lib/glc/actions.svelte.js';
	import Field from '#lib/glc/components/Field.svelte';
	import { errorText } from '#lib/glc/format.js';
	import { g } from '#lib/glc/i18n/index.js';
	import { anonymize, getScopes, setScope, setSettings } from '#lib/glc/remotes/scopes.remote.js';

	const RESOURCE = 'butce.yonetim.kapsam';
	const toaster = createToaster({ name: 'scope-toaster' });
	const work = new Work(toaster);
	const drawer = createHashDrawer({ noIdCommands: [] });
	const query = getScopes();
	const data = $derived(query.current);
	const user = $derived(data?.users.find((u) => u.id === drawer.id));

	// Çekmece yenilemeyle ya da bağlantıyla da açılır: alanlar düğmeden değil, açık olan kullanıcıdan dolar
	let all = $derived(user?.scope?.all ?? false);
	let companies = $derived(user?.scope?.companies ?? []);
	let centers = $derived((user?.scope?.costCenters ?? []).map(String));
	let search = $state('');

	const companyNames = $derived(new Map(data?.companies.map((c) => [c.id, c.name])));
	const centerNames = $derived(new Map(data?.costCenters.map((c) => [c.id, `${c.code} ${c.name}`])));
	const summary = (s: NonNullable<typeof data>['users'][number]['scope']) =>
		!s ? g('Hiçbir veri') : s.all ? g('Bütün veriler') : [...s.companies.map((c) => companyNames.get(c)), ...s.costCenters.map((c) => centerNames.get(c))].join(', ');
	const users = $derived((data?.users ?? []).filter((u) => `${u.name} ${u.email} ${u.roles}`.toLocaleLowerCase('tr').includes(search.toLocaleLowerCase('tr'))));

	const save = async (e: SubmitEvent) => {
		e.preventDefault();
		const scope = { userId: drawer.id, all, companies: all ? [] : companies, costCenters: all ? [] : centers.map(Number) };
		if (await work.run(() => setScope(scope), t('toast_saved_title'))) drawer.closeClean();
	};
	const clean = async () => {
		const message = g('Kişiler, ödemeleri ve bordro satırları kalıcı olarak silinir. Şirket raporu ve bütçe aktarımı kalır.');
		if (await confirm({ message, yes: g('Arındır'), no: t('close'), danger: true })) await work.run(() => anonymize(), t('toast_saved_title'));
	};
	let retention = $state<number | null>(null);

	await getMyAccess();
	const access = $derived(getMyAccess().current?.access ?? {});
	const editable = $derived(can(access, RESOURCE, 'update'));
</script>

<Toasts toasterName="scope-toaster" />

<Page>
	<Page.Header>
		<Page.Header.Title description={g('Yetki ekranı hangi sayfaların açılacağını, burası hangi şirketin verisinin görüleceğini belirler.')}>
			<div class="w-52"><input.Text type="search" size="sm" placeholder={g('Ara')} aria-label={g('Ara')} bind:value={search} /></div>
		</Page.Header.Title>
	</Page.Header>
	<Page.Main>
		{#if query.error}
			<Page.Main.Empty title={t('error')} description={errorText(query.error)} />
		{:else if data}
			<div class="mx-auto flex w-5xl max-w-full flex-col gap-4 p-4 text-sm">
				<section class="slc-card flex flex-wrap items-center gap-6 p-4">
					<input.Bool
						value={data.settings.separateApprovers}
						text={g('İki onayı farklı kişiler verir')}
						disabled={!editable || work.busy}
						onValueChange={(a) => !a.initial && work.run(() => setSettings({ ...data.settings, separateApprovers: a.value }), t('toast_saved_title'))}
					/>
					<div class="flex items-center gap-2">
						<span>{g('Kişi verisi saklama süresi, yıl (0: sınırsız)')}</span>
						<div class="w-20">
							<input.Number
								size="sm"
								aria-label={g('Kişi verisi saklama süresi, yıl (0: sınırsız)')}
								min="0"
								max="100"
								disabled={!editable}
								value={data.settings.retentionYears}
								onValueChange={(a) => !a.initial && (retention = a.value)}
							/>
						</div>
						{#if retention !== null && retention !== data.settings.retentionYears}
							<input.Button
								size="sm"
								label={g('Kaydet')}
								loading={work.busy}
								onclick={() => work.run(() => setSettings({ ...data.settings, retentionYears: retention ?? 0 }), t('toast_saved_title'))}
							/>
						{/if}
					</div>
					{#if data.expired.length}
						<div class="flex w-full flex-wrap items-center gap-3" data-testid="expired">
							<span>
								{g('Saklama süresi dolan versiyonlar')}: {data.expired.map((x) => `${x.period}, ${x.scenario} v${x.no}`).join('; ')}
							</span>
							{#if editable}<input.Button size="sm" color="danger" label={g('Kişilerden arındır')} loading={work.busy} onclick={clean} />{/if}
						</div>
					{/if}
				</section>
				<div class="slc-card overflow-x-auto">
					<table class="w-full" data-testid="scopes">
						<thead class="text-fg-muted text-left">
							<tr><th class="px-4 py-2">{g('Kullanıcı')}</th><th class="px-2">{g('Roller')}</th><th class="px-2">{g('Görebildiği veri')}</th><th></th></tr>
						</thead>
						<tbody>
							{#each users as u (u.id)}
								<tr class="border-line border-t">
									<td class="px-4 py-2"><span class="text-fg font-medium">{u.name}</span><br /><span class="text-fg-subtle">{u.email}</span></td>
									<td class="px-2">{u.roles}</td>
									<td class={['px-2', !u.scope && 'text-fg-subtle']}>{summary(u.scope)}</td>
									<td class="px-4 text-right">
										{#if u.self}<span class="text-fg-subtle">{g('Kendiniz')}</span>
										{:else if editable}<button type="button" class="slc-btn-outline h-8 px-2" onclick={() => drawer.show('update', u.id)}>{g('Değiştir')}</button>{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</div>
		{/if}
	</Page.Main>
	<Page.Drawer>
		<Drawer bind:this={drawer.ref} {@attach drawer.watch} onBeforeClose={drawer.beforeClose}>
			{#if data && user && drawer.cmd === 'update'}
				<DrawerFormContent>
					<DrawerFormContent.Header label={user.name}>
						<input.Button icon="close" iconOnly label={t('close')} class="rounded-full!" variant="ghost" color="neutral" onclick={drawer.close} />
					</DrawerFormContent.Header>
					<form class="flex min-h-0 flex-1 flex-col" onsubmit={save}>
						<div class="flex-1 overflow-y-auto p-4">
							<input.Bool bind:value={all} text={g('Bütün veriler')} />
							{#if !all}
								<Field label={g('Şirketler')}>
									<input.Select
										multiple
										status="with-field"
										size="sm"
										aria-label={g('Şirketler')}
										options={data.companies.map((c) => ({ value: c.id, label: c.name }))}
										bind:value={companies}
									/>
								</Field>
								<Field label={g('Maliyet merkezleri')} note={g('Seçilen şirketlerin bütün maliyet merkezleri zaten görünür.')}>
									<input.Select
										multiple
										status="with-field"
										size="sm"
										aria-label={g('Maliyet merkezleri')}
										options={data.costCenters.map((c) => ({ value: String(c.id), label: `${c.code} ${c.name} | ${c.company}` }))}
										bind:value={centers}
									/>
								</Field>
							{/if}
						</div>
						<div class="border-line flex justify-between border-t p-4">
							<input.Button variant="ghost" color="neutral" label={t('close')} onclick={drawer.close} />
							<input.Button type="submit" label={g('Kaydet')} loading={work.busy} />
						</div>
					</form>
				</DrawerFormContent>
			{/if}
		</Drawer>
	</Page.Drawer>
</Page>

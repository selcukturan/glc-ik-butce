<script lang="ts">
	import { t } from '#lib/app/localization/index.js';
	import { Page, TabTitle, DrawerFormContent } from '#lib/components/templates/index.js';
	import * as input from '#lib/components/ui/inputs/index.js';
	import * as formInput from '#lib/components/ui/form_inputs/index.js';
	import * as dt from '#lib/components/ui/datatable/index.js';
	import { Drawer, createHashDrawer } from '#lib/components/ui/drawer/index.js';
	import { Toasts, createToaster } from '#lib/components/ui/toast/index.js';
	import { TABLE, createFormSchema, updateFormSchema } from './page.shared';
	import { getOne, getList, createForm, updateForm } from './page.remote';
	import { can } from '#lib/app/acl/access.js';
	import { getMyAccess } from '#lib/remotes/acl.remote.js';
	import { Icon } from '#lib/components/icons/index.js';
	import { tooltip } from '#lib/attachments/index.js';

	const toaster = createToaster({ name: 'page-toaster' });
	const list = dt.createList(getList, TABLE.listParamsSchema, { autoLoad: true }); // filtre + sayfalama + sıralama + sorgu
	const drawer = createHashDrawer(); // #cmd=update&id=... → drawer

	type Item = Awaited<ReturnType<typeof getList>>['items'][number];
	let table = $state<ReturnType<typeof dt.DataTable<Item>>>(); // bind:this → table.helpers (copy, focus, ...)

	// create/update ortak kaydetme: gönderim, listeyi tazeleme, drawer'ı kapatma, bildirim (alan hataları inputların altında)
	const save = formInput.createFormSave({ list, drawer, onSuccess: toaster.success, onError: toaster.error });

	// await en sonda: await'ten sonraki kod bileşen bağlamında çalışmaz (getContext: createToaster… hata verir)
	// İzinler (acl_resources: butce.tanim.sirket): izin olmayan işlemin düğmesi görünmez, hücreler düzenlenemez.
	// Asıl kontrol sunucuda (page.remote.ts → requirePermission); bu yalnızca arayüz.
	await getMyAccess(); // ilk yükleme; tazelemeler senkron (bkz. app-layout)
	const access = $derived(getMyAccess().current?.access ?? {});
	const allow = $derived({
		create: can(access, 'butce.tanim.sirket', 'create'),
		update: can(access, 'butce.tanim.sirket', 'update'),
		view: can(access, 'butce.tanim.sirket', 'view')
	});
</script>

<!-- create ve update formlarının ortak inputları; kurallar page.shared.ts şemasından gelir -->
{#snippet recordInputs(fields: typeof createForm.fields, data: Partial<Item>)}
	<formInput.Text label="glc_company_code" field={fields.code} value={data.code} />
	<formInput.Text label="glc_company_name" field={fields.name} value={data.name} />
	<formInput.Bool label="glc_company_manufacturing" text={t('yes')} field={fields.manufacturing} value={data.manufacturing ?? false} />
	<formInput.Bool label="glc_company_treasury_incentive" text={t('yes')} field={fields.treasuryIncentive} value={data.treasuryIncentive ?? true} />
	<formInput.Bool label="glc_active" text={t('yes')} field={fields.active} value={data.active ?? true} />
{/snippet}

{#snippet closeButton()}
	<input.Button icon="close" iconOnly label={t('close')} class="rounded-full!" variant="ghost" color="neutral" onclick={drawer.close} />
{/snippet}

<TabTitle />

<Toasts toasterName="page-toaster" />

<Page>
	<Page.Header>
		<Page.Header.Table>
			<dt.FilterBar {list} filters={TABLE.filters} />
			<!-- ayraç: filtre grubu | tablo eylemi -->
			<span class="bg-line mx-1 hidden h-6 w-px sm:block" aria-hidden="true"></span>
			<button
				type="button"
				class="slc-icon-button border-line-strong border disabled:cursor-not-allowed disabled:opacity-50"
				aria-label={t('refresh')}
				onclick={list.refresh}
				disabled={list.loading}
				{@attach tooltip(t('refresh'))}
			>
				<Icon name={list.loading ? 'loader' : 'refresh'} size={16} class={list.loading ? 'animate-spin' : ''} />
			</button>
			{#snippet actions()}
				<Page.Header.Links />
				{#if allow.create}
					<button type="button" class="slc-btn-primary h-9 px-3" onclick={() => drawer.show('create')}>
						<Icon name="plus" size={16} />
						{t('create')}
					</button>
				{/if}
			{/snippet}
		</Page.Header.Table>
	</Page.Header>
	<Page.Main>
		<Page.Main.Table>
			<dt.DataTable
				bind:this={table}
				{list}
				persist="butce-tanim-sirket"
				freezeLeft={1}
				columns={TABLE.columnsFor<Item>({
					prepend: [{ field: '_actions', type: 'actions', label: 'dt_actions' }]
				})}
				onRowActivate={(row) => (allow.update ? drawer.show('update', row.id) : allow.view && drawer.show('view', row.id))}
				onLoad={({ reason, totalItems }) => reason === 'query' && totalItems === 0 && toaster.add({ type: 'info', title: t('dt_no_data') })}
				onError={(error) => toaster.error(error)}
				rowClass={(row) => (row.active ? undefined : 'opacity-60')}
			>
				<!-- Sağ tık menüsü: konum, kapanma ve odağı tablo yönetir (ContextMenu tuşu / Shift+F10 da açar) -->
				{#snippet contextMenu(row)}
					{#if allow.update}<dt.MenuItem label={t('update')} onclick={() => drawer.show('update', row.id)} />{/if}
					<dt.MenuItem label={t('dt_copy')} onclick={() => table?.helpers.copy()} />
				{/snippet}
				{#snippet actions(row)}
					{#if allow.update}<dt.ActionButton label={t('update')} icon="update" onclick={() => drawer.show('update', row.id)} />{/if}
					{#if allow.view}<dt.ActionButton label={t('view')} icon="view" onclick={() => drawer.show('view', row.id)} />{/if}
				{/snippet}
			</dt.DataTable>
		</Page.Main.Table>
	</Page.Main>
	<Page.Drawer>
		<Drawer bind:this={drawer.ref} {@attach drawer.watch} onBeforeClose={drawer.beforeClose}>
			{#if drawer.cmd === 'create' && allow.create}
				<!-- .for(): drawer her açılışta temiz bir form örneği alır; kapanınca örnek (değerler, hatalar) silinir -->
				{const form = $derived(createForm.for('create'))}
				<DrawerFormContent>
					<DrawerFormContent.Header label={t('create')}>{@render closeButton()}</DrawerFormContent.Header>
					<DrawerFormContent.Content boundary>
						<DrawerFormContent.Content.Form schema={createFormSchema} {form} onIsChange={drawer.setChanged} {...form.preflight(createFormSchema).enhance(save)}>
							{#snippet inputs()}
								{@render recordInputs(form.fields, {})}
							{/snippet}
							{#snippet buttons({ isChanged } = {})}
								<formInput.Button variant="ghost" color="neutral" label={t('close')} onclick={drawer.close} />
								<formInput.ButtonGroup>
									<formInput.Button type="reset" variant="ghost" color="neutral" label={t('form_reset')} disabled={!isChanged} />
									<formInput.Button type="submit" label={t('create')} disabled={Boolean(form.pending)} />
								</formInput.ButtonGroup>
							{/snippet}
						</DrawerFormContent.Content.Form>
					</DrawerFormContent.Content>
				</DrawerFormContent>
			{:else if drawer.cmd === 'update' && drawer.id && allow.update}
				{const form = $derived(updateForm.for(drawer.id))}
				<DrawerFormContent>
					<DrawerFormContent.Header label={t('update')}>{@render closeButton()}</DrawerFormContent.Header>
					<DrawerFormContent.Content boundary>
						{const record = $derived(await getOne({ id: drawer.id, timestamp: Date.now() }))}
						<DrawerFormContent.Content.Form schema={updateFormSchema} {form} onIsChange={drawer.setChanged} {...form.preflight(updateFormSchema).enhance(save)}>
							{#snippet inputs()}
								<formInput.Hidden field={form.fields.id} value={record.id} />
								{@render recordInputs(form.fields, record)}
							{/snippet}
							{#snippet buttons({ isChanged } = {})}
								<formInput.Button variant="ghost" color="neutral" label={t('close')} onclick={drawer.close} />
								<formInput.ButtonGroup>
									<formInput.Button type="reset" variant="ghost" color="neutral" label={t('form_reset')} disabled={!isChanged} />
									<formInput.Button type="submit" variant="filled" color="neutral" label={t('update')} disabled={Boolean(form.pending) || !isChanged} />
								</formInput.ButtonGroup>
							{/snippet}
						</DrawerFormContent.Content.Form>
					</DrawerFormContent.Content>
				</DrawerFormContent>
			{:else if drawer.cmd === 'view' && drawer.id && allow.view}
				<DrawerFormContent>
					<DrawerFormContent.Header label={t('view')}>{@render closeButton()}</DrawerFormContent.Header>
					<DrawerFormContent.Content boundary>
						{const record = $derived(await getOne({ id: drawer.id, timestamp: Date.now() }))}
						<dt.RecordView {record} columns={TABLE.columns} />
					</DrawerFormContent.Content>
				</DrawerFormContent>
			{/if}
		</Drawer>
	</Page.Drawer>
</Page>

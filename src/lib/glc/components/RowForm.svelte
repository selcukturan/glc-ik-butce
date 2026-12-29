<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { t } from '#lib/app/localization/index.js';
	import * as input from '#lib/components/ui/inputs/index.js';
	import { cellText, errorText, fromPercent, toPercent } from '../format.js';
	import { g } from '../i18n/index.js';
	import { boolLabels, type Cell, type Column, type Option, type RefName, type Row, type RowError } from '../sheets/types.js';

	/** Sayfa tanımından üretilen form: tek satır ekler ya da günceller */
	type Props = {
		columns: Column[];
		/** Güncellenen satır; yenide undefined */
		row?: Row;
		/** Seçilebilecek aylar (aa.yyyy) */
		months: string[];
		options: Partial<Record<RefName, Option[]>>;
		readonly?: boolean;
		/** Değişiklik yokken de kaydedilebilir (kontrol bekleyen satırın onayı) */
		alwaysSave?: boolean;
		save: (cells: Row) => Promise<RowError[]>;
		onChange: (changed: boolean) => void;
		onClose: () => void;
		/** Alanların altında: formdaki değerler ve hataların yazılacağı yer */
		extra?: Snippet<[{ cells: () => Row; onErrors: (errors: RowError[]) => void }]>;
	};
	const { columns, row, months, options, readonly = false, alwaysSave = false, save, onChange, onClose, extra }: Props = $props();

	// Formun başlangıç değerleri: satır değişince form {#key} ile yeniden kurulur
	const start = untrack(() => Object.fromEntries(columns.map((c): [string, Cell] => [c.key, row ? (row[c.key] ?? null) : (c.initial ?? null)])));
	const cells = $state<Row>({ ...start });
	const uid = $props.id();
	let errors = $state<RowError[]>([]);
	let failure = $state('');
	let saving = $state(false);
	const changed = $derived(columns.some((c) => (cells[c.key] ?? null) !== (start[c.key] ?? null)));

	const visible = $derived(columns.filter((c) => c.type !== 'info' || (row && row[c.key] !== null)));
	const main = $derived(visible.filter((c) => c.group !== 'months'));
	const monthly = $derived(visible.filter((c) => c.group === 'months'));

	const set = (key: string, value: Cell) => {
		cells[key] = value === '' ? null : value;
		errors = errors.filter((e) => e.column !== key);
		onChange(changed);
	};
	const errorsOf = (key: string) => errors.filter((e) => e.column === key);
	const general = $derived(errors.filter((e) => !visible.some((c) => c.key === e.column)));

	// Uzun listede (siciller) açılır liste yerine yazarak arama
	const SHORT = 60;
	const listOf = (c: Column) => options[c.ref!] ?? [];
	const translated = (o: Option[]) => o.map((x) => ({ value: x.label, label: g(x.label) }));

	const submit = async (e: SubmitEvent) => {
		e.preventDefault();
		if (saving) return;
		saving = true;
		failure = '';
		try {
			errors = await save($state.snapshot(cells));
		} catch (err) {
			failure = errorText(err);
		} finally {
			saving = false;
		}
	};
	const reset = () => {
		Object.assign(cells, start);
		errors = [];
		failure = '';
		onChange(false);
	};
	const copyRight = (from: number) => {
		for (const c of monthly.slice(from + 1)) set(c.key, cells[monthly[from].key]);
	};
</script>

{#snippet control(c: Column)}
	{const id = $derived(`${uid}-${c.key}`)}
	{const value = $derived(cells[c.key])}
	{const invalid = $derived(errorsOf(c.key).length > 0)}
	{#if c.type === 'info' || readonly}
		<p class="text-fg px-3 text-sm">{cellText(c, value) || '—'}</p>
	{:else if c.type === 'bool' && !c.options}
		<div class="px-3">
			<input.Bool {id} value={value === true} text={g(value === true ? 'Evet' : 'Hayır')} onValueChange={(a) => !a.initial && set(c.key, a.value)} />
		</div>
	{:else if c.type === 'bool'}
		<input.Select
			status="with-field"
			size="sm"
			required={c.required}
			aria-label={g(c.header)}
			aria-invalid={invalid}
			options={translated(c.options!)}
			value={value === null ? '' : boolLabels(c)[value ? 0 : 1]}
			onValueChange={(a) => !a.initial && set(c.key, a.value === '' ? null : a.value === boolLabels(c)[0])}
		/>
	{:else if c.type === 'choice' || (c.type === 'month' && months.length) || (c.type === 'ref' && listOf(c).length <= SHORT)}
		<input.Select
			status="with-field"
			size="sm"
			required={c.required}
			aria-label={g(c.header)}
			aria-invalid={invalid}
			options={c.type === 'choice' ? translated(c.options!) : c.type === 'month' ? months.map((m) => ({ value: m, label: m })) : listOf(c)}
			value={String(value ?? '')}
			onValueChange={(a) => !a.initial && set(c.key, a.value)}
		/>
	{:else if c.type === 'refs' && listOf(c).length <= SHORT}
		<input.Select
			multiple
			status="with-field"
			size="sm"
			aria-label={g(c.header)}
			options={listOf(c)}
			value={value
				? String(value)
						.split(';')
						.map((x) => x.trim())
				: []}
			onValueChange={(a) => !a.initial && set(c.key, a.value.join('; '))}
		/>
	{:else if c.type === 'date'}
		<input.Date
			{id}
			status="with-field"
			size="sm"
			aria-invalid={invalid}
			value={String(value ?? '').slice(0, 10)}
			onValueChange={(a) => !a.initial && set(c.key, a.value)}
		/>
	{:else if ['money', 'rate', 'factor', 'hours', 'int'].includes(c.type)}
		<input.Number
			{id}
			nullable
			step="any"
			status="with-field"
			size="sm"
			aria-invalid={invalid}
			value={value === null ? null : c.type === 'rate' ? toPercent(Number(value)) : Number(value)}
			onValueChange={(a) => !a.initial && set(c.key, a.value === null ? null : c.type === 'rate' ? fromPercent(a.value) : a.value)}
		/>
	{:else}
		<input.Text
			{id}
			status="with-field"
			size="sm"
			maxlength={c.type === 'refs' ? 4000 : 200}
			list={c.type === 'ref' ? `${id}-list` : undefined}
			autocomplete="off"
			aria-invalid={invalid}
			value={String(value ?? '')}
			onValueChange={(a) => !a.initial && set(c.key, a.value)}
		/>
		{#if c.type === 'ref'}
			<datalist id="{id}-list">
				{#each listOf(c) as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
			</datalist>
		{/if}
	{/if}
{/snippet}

{#snippet field(c: Column)}
	<div class="flex flex-col gap-1.5 py-2" data-field={c.key}>
		<label class="text-fg-muted text-[13px] leading-4 font-medium" for="{uid}-{c.key}">
			{g(c.header)}{c.type === 'rate' ? ' (%)' : ''}{#if c.required && !readonly}<span class="text-danger-text" aria-hidden="true">&nbsp;*</span>{/if}
		</label>
		<div class={[c.type !== 'info' && !readonly && !(c.type === 'bool' && !c.options) && 'slc-field rounded-lg', 'flex min-h-9 flex-col justify-center']}>
			{@render control(c)}
		</div>
		{#if c.note && !readonly}<p class="text-fg-subtle text-xs">{g(c.note)}</p>{/if}
		<div class="text-danger-text text-xs font-medium empty:hidden" role="status">
			{#each errorsOf(c.key) as e, i (i)}<p>{g(e.message, e.params)}</p>{/each}
		</div>
	</div>
{/snippet}

<form class="flex min-h-0 flex-1 flex-col" onsubmit={submit} novalidate>
	<div class="min-h-0 flex-1 overflow-y-auto p-4">
		{#each main as c (c.key)}{@render field(c)}{/each}
		{#if monthly.length}
			<div class="grid grid-cols-2 gap-x-3">
				{#each monthly as c, i (c.key)}
					<div class="relative">
						{@render field(c)}
						{#if !readonly && i < monthly.length - 1 && cells[c.key] !== null}
							<button type="button" class="text-accent-text absolute top-1.5 right-0 text-xs hover:underline" onclick={() => copyRight(i)}>
								{g('Sonrakilere kopyala')}
							</button>
						{/if}
					</div>
				{/each}
			</div>
		{/if}
		{@render extra?.({ cells: () => $state.snapshot(cells), onErrors: (list) => (errors = list) })}
	</div>
	<div class="text-danger-text border-line border-t px-4 py-2 text-sm empty:hidden" role="alert">
		{#if failure}<p>{failure}</p>{/if}
		{#each general as e, i (i)}<p>{g(e.message, e.params)}</p>{/each}
	</div>
	<div class="border-line flex items-center justify-between border-t p-4">
		<input.Button variant="ghost" color="neutral" label={t('close')} onclick={onClose} />
		{#if !readonly}
			<div class="flex gap-2">
				<input.Button variant="ghost" color="neutral" label={t('form_reset')} disabled={!changed} onclick={reset} />
				<input.Button type="submit" label={row ? t('update') : t('create')} loading={saving} disabled={Boolean(row) && !changed && !alwaysSave} />
			</div>
		{/if}
	</div>
</form>

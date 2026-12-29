import { and, asc, eq, inArray } from 'drizzle-orm';
import { fold, type Option, type RefName } from '../../sheets/types.js';
import { personFilter, type Context } from '../context.js';
import { db } from '../db/index.js';
import {
	accountCodes,
	budgetCodes,
	companies,
	contractTypes,
	costCenters,
	jobs,
	jobTypes,
	organizations,
	paymentTypes,
	persons,
	personnelClasses,
	workTypes
} from '../db/schema.js';

export type RefId = string | number;

/** Dosyada ve ekranda ad ya da kod yazılır, kayıtta kimlik durur */
export class RefTable {
	readonly labels = new Map<RefId, string>();
	readonly options: Option[] = [];
	/** null: aynı ad birden çok kayıtta */
	readonly #ids = new Map<string, RefId | null>();

	/** @param aliases ikinci ve sonraki adlar yalnızca aramada kullanılır */
	add(id: RefId, label: string, optionLabel = label, aliases: string[] = []) {
		this.labels.set(id, label);
		this.options.push({ value: label, label: optionLabel });
		this.#set(label, id, true);
		for (const a of aliases) this.#set(a, id, false);
	}

	#set(name: string, id: RefId, strong: boolean) {
		const key = fold(name);
		const old = this.#ids.get(key);
		if (old === undefined || (strong && old === null)) this.#ids.set(key, id);
		else if (old !== id && !strong) this.#ids.set(key, null);
	}

	/** undefined: yok; null: birden çok kayıt */
	find(name: string): RefId | null | undefined {
		return this.#ids.get(fold(name));
	}
}

export type Refs = Partial<Record<RefName, RefTable>> & { personNames: Map<number, string> };

const SEPARATOR = ' | ';
/** Şirkete bağlı adlar: başka şirkette de varsa "Ad | Şirket" biçiminde gösterilir */
function companyScoped(rows: { id: number; name: string; title?: string; company: string }[]): RefTable {
	const table = new RefTable();
	const count = new Map<string, number>();
	for (const r of rows) count.set(fold(r.name), (count.get(fold(r.name)) ?? 0) + 1);
	for (const r of rows) {
		const full = r.name + SEPARATOR + r.company;
		const label = count.get(fold(r.name))! > 1 ? full : r.name;
		const title = r.title ? `${r.name} ${r.title}` : r.name;
		table.add(r.id, label, label === full ? title + SEPARATOR + r.company : title, [full, r.name, title]);
	}
	return table;
}

const named = (rows: { id: RefId; name: string }[]) => {
	const table = new RefTable();
	for (const r of rows) table.add(r.id, r.name);
	return table;
};
const coded = (rows: { id: number; code: string; name: string }[]) => {
	const table = new RefTable();
	for (const r of rows) table.add(r.id, r.code, `${r.code} ${r.name}`, [`${r.code} ${r.name}`]);
	return table;
};

export const INSURANCE_KINDS = ['health', 'life', 'pension'] as const;
const INSURANCE_NAMES: Record<string, string> = { health: 'Özel sağlık', life: 'Hayat ve ferdi kaza', pension: 'Bireysel emeklilik' };
export const SHARE_ITEMS: [string, string][] = [
	['sgk', 'İşveren SGK payı'],
	['unemployment', 'İşveren işsizlik payı'],
	['incentive', 'SGK teşviki']
];

const types = (rows: (typeof paymentTypes.$inferSelect)[]) => named(rows);
const LOADERS: Record<RefName, (ctx: Context, refs: Refs) => Promise<RefTable>> = {
	companies: async () => {
		const table = new RefTable();
		for (const c of await db.select().from(companies).orderBy(asc(companies.name))) table.add(c.id, c.name, c.name, c.code ? [c.code] : []);
		return table;
	},
	organizations: async () =>
		companyScoped(
			await db
				.select({ id: organizations.id, name: organizations.name, company: companies.name })
				.from(organizations)
				.innerJoin(companies, eq(companies.id, organizations.companyId))
				.orderBy(asc(organizations.name))
		),
	costCenters: async () =>
		companyScoped(
			await db
				.select({ id: costCenters.id, name: costCenters.code, title: costCenters.name, company: companies.name })
				.from(costCenters)
				.innerJoin(companies, eq(companies.id, costCenters.companyId))
				.orderBy(asc(costCenters.code))
		),
	jobTypes: async () => named(await db.select().from(jobTypes).orderBy(asc(jobTypes.name))),
	jobs: async () => named(await db.select().from(jobs).orderBy(asc(jobs.name))),
	classes: async () => named(await db.select().from(personnelClasses).orderBy(asc(personnelClasses.name))),
	workTypes: async () => named(await db.select().from(workTypes).orderBy(asc(workTypes.name))),
	contractTypes: async () => named(await db.select().from(contractTypes).orderBy(asc(contractTypes.name))),
	recurringTypes: async () => {
		const rows = await db.select().from(paymentTypes).where(eq(paymentTypes.group, 'recurring')).orderBy(asc(paymentTypes.name));
		return types(rows.filter((t) => t.kind !== 'meal' && !(INSURANCE_KINDS as readonly string[]).includes(t.kind)));
	},
	insuranceTypes: async () => {
		const table = new RefTable();
		const rows = await db
			.select()
			.from(paymentTypes)
			.where(inArray(paymentTypes.kind, [...INSURANCE_KINDS]))
			.orderBy(asc(paymentTypes.name));
		// Onaylı şablonlarda sigortanın kısa adı yazar
		for (const t of rows) table.add(t.id, t.name, t.name, [INSURANCE_NAMES[t.kind]]);
		return table;
	},
	extraTypes: async () => {
		const rows = await db.select().from(paymentTypes).where(eq(paymentTypes.group, 'extra')).orderBy(asc(paymentTypes.name));
		return types(rows.filter((t) => t.kind !== 'overtime' && t.kind !== 'bonus'));
	},
	items: async () => {
		const table = new RefTable();
		for (const t of await db.select().from(paymentTypes).orderBy(asc(paymentTypes.name))) table.add(`p:${t.id}`, t.name);
		for (const [id, label] of SHARE_ITEMS) table.add(id, label);
		return table;
	},
	accountCodes: async () => coded(await db.select().from(accountCodes).orderBy(asc(accountCodes.code))),
	budgetCodes: async () => coded(await db.select().from(budgetCodes).orderBy(asc(budgetCodes.code))),
	persons: async (ctx, refs) => {
		const table = new RefTable();
		if (!ctx.version) return table;
		const rows = await db
			.select({ id: persons.id, code: persons.code, name: persons.name, company: companies.name })
			.from(persons)
			.innerJoin(companies, eq(companies.id, persons.companyId))
			.where(and(eq(persons.versionId, ctx.version.id), personFilter(ctx.scope)))
			.orderBy(asc(persons.code));
		const count = new Map<string, number>();
		for (const r of rows) count.set(r.code, (count.get(r.code) ?? 0) + 1);
		for (const r of rows) {
			const full = r.code + SEPARATOR + r.company;
			table.add(r.id, count.get(r.code)! > 1 ? full : r.code, `${r.code} ${r.name}`, [full, r.code]);
			refs.personNames.set(r.id, r.name);
		}
		return table;
	}
};

export async function loadRefs(ctx: Context, names: Iterable<RefName>): Promise<Refs> {
	const refs: Refs = { personNames: new Map() };
	await Promise.all([...new Set(names)].map(async (n) => (refs[n] = await LOADERS[n](ctx, refs))));
	return refs;
}

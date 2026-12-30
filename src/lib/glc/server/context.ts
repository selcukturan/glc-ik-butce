import { and, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import type { PeriodInfo } from '../sheets/types.js';
import { currentUserId, type Transaction } from './audit.js';
import { db } from './db/index.js';
import { budgetPeriods, entries, persons, scenarios, userScopes, userVersions, versions } from './db/schema.js';

/** Kullanıcının veri kapsamı. Kaydı olmayan hiçbir bütçe verisi görmez: en üst roller de buna dahildir. */
export interface DataScope {
	all: boolean;
	companies: string[];
	costCenters: number[];
}

export interface VersionInfo extends PeriodInfo {
	id: number;
	no: number;
	note: string | null;
	status: (typeof versions.$inferSelect)['status'];
	stale: boolean;
	limitYearlyOvertime: boolean;
	scenarioId: number;
	scenario: string;
	periodId: number;
	period: string;
	lastPayrollMonth: number;
	anonymized: boolean;
}

export interface Context {
	userId: string;
	scope: DataScope;
	version: VersionInfo | null;
}

/** Kullanıcıya gösterilecek hata. Metin Türkçe yazılır, ekranda çevrilir (i18n/index.ts). */
export class UserError extends Error {
	constructor(
		message: string,
		readonly params?: Record<string, string | number>
	) {
		super(message);
	}
}

/** Remote fonksiyonun sonunda: kullanıcı hatası 400 olur, diğerleri throwDbError'a bırakılır */
export function throwUserError(err: unknown): void {
	if (err instanceof UserError) error(400, err.message, { type: 'general', errorId: err.params ? JSON.stringify(err.params) : 'glc' });
}

export async function getScope(userId: string): Promise<DataScope> {
	const rows = await db.select().from(userScopes).where(eq(userScopes.userId, userId));
	return {
		all: rows.some((r) => r.companyId === null && r.costCenterId === null),
		companies: rows.filter((r) => r.companyId !== null && r.costCenterId === null).map((r) => r.companyId!),
		costCenters: rows.filter((r) => r.costCenterId !== null).map((r) => r.costCenterId!)
	};
}

export const hasScope = (s: DataScope) => s.all || s.companies.length > 0 || s.costCenters.length > 0;

/** Onay bütün kurumun bütçesini kilitler ya da açar: göremediği veriyi kimse onaylayamaz */
export function requireFullScope(scope: DataScope): void {
	if (!scope.all) throw new UserError('Onay için veri kapsamınız "Bütün veriler" olmalı.');
}

const versionQuery = () =>
	db
		.select({
			id: versions.id,
			no: versions.no,
			note: versions.note,
			status: versions.status,
			stale: versions.stale,
			limitYearlyOvertime: versions.limitYearlyOvertime,
			scenarioId: scenarios.id,
			scenario: scenarios.name,
			periodId: budgetPeriods.id,
			period: budgetPeriods.name,
			lastPayrollMonth: budgetPeriods.lastPayrollMonth,
			firstMonth: budgetPeriods.firstMonth,
			lastMonth: budgetPeriods.lastMonth,
			anonymized: sql<boolean>`${versions.anonymizedAt} is not null`
		})
		.from(versions)
		.innerJoin(scenarios, eq(scenarios.id, versions.scenarioId))
		.innerJoin(budgetPeriods, eq(budgetPeriods.id, scenarios.periodId));

export async function getVersion(id: number): Promise<VersionInfo | null> {
	return (await versionQuery().where(eq(versions.id, id)))[0] ?? null;
}

/** Oturumdaki kullanıcı, kapsamı ve üzerinde çalıştığı versiyon */
export async function getContext(versionId?: number): Promise<Context> {
	const userId = currentUserId();
	const [scope, selected] = await Promise.all([
		getScope(userId),
		versionId === undefined ? db.select().from(userVersions).where(eq(userVersions.userId, userId)) : [{ versionId }]
	]);
	return { userId, scope, version: selected[0] ? await getVersion(selected[0].versionId) : null };
}

export function requireVersion(ctx: Context): VersionInfo {
	if (!ctx.version) throw new UserError('Önce "Bütçe dönemi" ekranından bir versiyon seçin.');
	return ctx.version;
}

export function requireDraft(status: VersionInfo['status']): void {
	if (status !== 'draft') throw new UserError('Versiyon kilitli: yalnızca taslak değiştirilebilir.');
}

/**
 * Girdi yazmadan önce: versiyon taslak değilse yazılmaz. Hesap eskidiği için işaretlenir.
 * Kilit `update` değildir: süren hesap yabancı anahtarla versiyonu tutar, kayıt hesabın bitmesini beklememeli.
 */
export async function lockDraft(tx: Transaction, versionId: number): Promise<void> {
	const [v] = await tx.select({ status: versions.status }).from(versions).where(eq(versions.id, versionId)).for('no key update');
	if (!v) throw new UserError('Versiyon bulunamadı.');
	requireDraft(v.status);
	await tx.update(versions).set({ stale: true }).where(eq(versions.id, versionId));
}

/** Ortak tanım, kod ya da yasal tutar değişince bütün taslakların hesabı eskir */
export async function staleDrafts(tx: Transaction): Promise<void> {
	await tx.update(versions).set({ stale: true }).where(eq(versions.status, 'draft'));
}

/** Kapsamdaki kişiler. Bölünmüş kişi, maliyet merkezlerinden biri kapsamdaysa görünür. */
export function personFilter(scope: DataScope): SQL | undefined {
	if (scope.all) return undefined;
	const parts: SQL[] = [];
	if (scope.companies.length) parts.push(inArray(persons.companyId, scope.companies));
	for (const column of [persons.costCenter1Id, persons.costCenter2Id, persons.costCenter3Id])
		if (scope.costCenters.length) parts.push(inArray(column, scope.costCenters));
	return parts.length ? or(...parts) : sql`false`;
}

/** Kapsamdaki girişler: kişiye, şirkete ya da maliyet merkezine bağlı olanlar. Bütün kuruma yazılanı yalnızca tam kapsam görür. */
export function entryFilter(scope: DataScope): SQL | undefined {
	if (scope.all) return undefined;
	const parts: SQL[] = [inArray(entries.personId, db.select({ id: persons.id }).from(persons).where(personFilter(scope)))];
	if (scope.companies.length) parts.push(inArray(entries.companyId, scope.companies));
	if (scope.costCenters.length) parts.push(inArray(entries.costCenterId, scope.costCenters));
	return or(...parts);
}

export const allOf = (...parts: (SQL | undefined)[]) => and(...parts);

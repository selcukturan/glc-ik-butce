import { command, query } from '$app/server';
import * as v from 'valibot';
import { requirePermission } from '#lib/server/acl.js';
import { writeDownload } from '../server/audit.js';
import { db } from '../server/db/index.js';
import { guard } from '../server/guard.js';
import { lastUpload, previewRow as runPreviewRow, undoUpload as runUndo } from '../server/preview.js';
import { STORES } from '../server/sheets/index.js';
import {
	applyUpload as runApply,
	approveRows as runApprove,
	approveSchema,
	loadScreen,
	previewUpload as runPreview,
	removeRows,
	removeSchema,
	rowSchema,
	saveRow,
	uploadSchema
} from '../server/sheets/store.js';

// Bütün giriş ekranlarının uçları. `screen` ekranın yetki kaynağıdır ve listeden seçilir: denetlenen kaynak ile okunan
// veri aynı anahtardan gelir, başka ekranın verisi istenemez.
const screen = v.picklist(Object.keys(STORES));

export const getScreen = query(screen, async (key) => {
	await requirePermission(key, 'list'); // 🔒
	return loadScreen(STORES[key]);
});

export const createRow = command(v.object({ screen, row: v.object({ ...rowSchema.entries, id: v.null() }) }), async (args) => {
	await requirePermission(args.screen, 'create'); // 🔒
	const result = await saveRow(STORES[args.screen], args.row);
	if (!result.errors.length) await getScreen(args.screen).refresh();
	return result;
});

export const updateRow = command(v.object({ screen, row: v.object({ ...rowSchema.entries, id: v.pipe(v.string(), v.maxLength(40)) }) }), async (args) => {
	await requirePermission(args.screen, 'update'); // 🔒
	const result = await saveRow(STORES[args.screen], args.row);
	if (!result.errors.length) await getScreen(args.screen).refresh();
	return result;
});

export const approveRows = command(v.object({ screen, rows: approveSchema }), async (args) => {
	await requirePermission(args.screen, 'update'); // 🔒
	const count = await runApprove(STORES[args.screen], args.rows);
	await getScreen(args.screen).refresh();
	return count;
});

export const deleteRows = command(v.object({ screen, rows: removeSchema }), async (args) => {
	await requirePermission(args.screen, 'delete'); // 🔒
	await removeRows(STORES[args.screen], args.rows);
	await getScreen(args.screen).refresh();
});

/** Kaydetmeden önce: giriş kime ne kadar yazacak, kim hariç kalacak */
export const previewRow = command(v.object({ screen, row: rowSchema }), async (args) => {
	await requirePermission(args.screen, 'list'); // 🔒
	return guard(() => runPreviewRow(STORES[args.screen], args.row));
});

export const getLastUpload = query(screen, async (key) => {
	await requirePermission(key, 'list'); // 🔒
	return guard(() => lastUpload(STORES[key]));
});

/** Son yüklemenin eklediği satırları siler */
export const undoUpload = command(v.object({ screen, versionId: v.number(), batch: v.pipe(v.string(), v.maxLength(40)) }), async (args) => {
	await requirePermission(args.screen, 'delete'); // 🔒
	const count = await guard(() => runUndo(STORES[args.screen], args));
	await Promise.all([getScreen(args.screen).refresh(), getLastUpload(args.screen).refresh()]);
	return count;
});

export const previewUpload = command(v.object({ screen, upload: uploadSchema }), async (args) => {
	await requirePermission(args.screen, 'create'); // 🔒
	return runPreview(STORES[args.screen], args.upload);
});

// Yükleme hem ekler hem günceller: iki izin de gerekir
export const applyUpload = command(v.object({ screen, upload: uploadSchema }), async (args) => {
	await requirePermission(args.screen, 'create'); // 🔒
	await requirePermission(args.screen, 'update'); // 🔒
	const result = await runApply(STORES[args.screen], args.upload);
	if (!result.errors.length) await Promise.all([getScreen(args.screen).refresh(), getLastUpload(args.screen).refresh()]);
	return result;
});

/** Dosya tarayıcıda, ekrandaki satırlardan üretilir; burada yetki denetlenir ve indirme kaydı yazılır */
export const logExport = command(v.object({ screen, versionId: v.nullable(v.number()), rows: v.number() }), async ({ screen, ...detail }) => {
	await requirePermission(screen, 'export'); // 🔒
	await guard(() => writeDownload(db, screen, detail));
});

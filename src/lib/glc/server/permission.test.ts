import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// PostgreSQL'de PocketBase'in koleksiyon kuralları gibi ikinci bir koruma yoktur: requirePermission unutulursa veri açılır.
// Bütçe ekranlarındaki her remote fonksiyonun ilk satırı `await requirePermission(kaynak, 'işlem')` olmalı.
const ROOTS = ['src/routes/(app)/app/butce', 'src/lib/glc'];
const REMOTE = new Set(['query', 'query.batch', 'query.live', 'form', 'command', 'prerender']);

/** Koruması olmayan dışa açık fonksiyonların adları */
function unguarded(source: string): { total: number; names: string[] } {
	const file = ts.createSourceFile('page.remote.ts', source, ts.ScriptTarget.Latest, true);
	const names: string[] = [];
	let total = 0;
	for (const statement of file.statements) {
		if (!ts.isVariableStatement(statement) || !statement.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
		for (const { name, initializer } of statement.declarationList.declarations) {
			if (!initializer || !ts.isCallExpression(initializer) || !REMOTE.has(initializer.expression.getText())) continue;
			total++;
			const handler = initializer.arguments.at(-1);
			const first = handler && ts.isArrowFunction(handler) && ts.isBlock(handler.body) ? handler.body.statements[0]?.getText() : undefined;
			if (!first || !/^await requirePermission\([^,()]+, '[a-z_]+'\);/.test(first)) names.push(name.getText());
		}
	}
	return { total, names };
}

const files = ROOTS.flatMap((root) => readdirSync(root, { recursive: true, encoding: 'utf8' }).map((path) => join(root, path))).filter((path) =>
	path.endsWith('.remote.ts')
);

describe('bütçe remote fonksiyonları', () => {
	it('denetim korumasız fonksiyonu yakalar', () => {
		expect(unguarded(`export const a = query(async () => { await requirePermission(R, 'list'); });\nexport const b = query(async () => db.select());`)).toEqual({
			total: 2,
			names: ['b']
		});
	});

	it.each(files)('%s: hepsi requirePermission ile başlar', (path) => {
		const { total, names } = unguarded(readFileSync(path, 'utf8'));
		expect(total).toBeGreaterThan(0);
		expect(names).toEqual([]);
	});
});

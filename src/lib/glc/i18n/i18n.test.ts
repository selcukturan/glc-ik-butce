import { globSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { EN } from './en.js';

// Ekranda görünen her Türkçe metnin İngilizcesi olmalı. Metinler koddan toplanır: g('…') çağrıları ve Türkçe harf taşıyan
// ya da büyük harfle başlayan metin sabitleri (kolon adları, açıklamalar, sunucu iletileri).

const files = globSync(['src/lib/glc/**/*.{ts,svelte}', 'src/routes/(app)/app/butce/**/*.svelte']).filter((f) => !/\.test\.ts$|\/(i18n|engine|starter|db)\//.test(f));
const isText = (s: string) => /[çğıöşüÇĞİÖŞÜ]/.test(s) || /^[A-Z][a-z]+/.test(s) || ['TL/ay', 'saat'].includes(s); // birimler

function textsOf(file: string): string[] {
	const source = readFileSync(file, 'utf8');
	const out = new Set<string>();
	for (const [, s] of source.matchAll(/\bg\(\s*'((?:[^'\\]|\\.)*)'/g)) out.add(s.replace(/\\(.)/g, '$1'));
	for (const [, a, b] of source.matchAll(/\bg\([^()']*\? '([^']*)' : '([^']*)'\)/g)) out.add(a).add(b);
	const code = file.endsWith('.svelte') ? [...source.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n') : source;
	const visit = (node: ts.Node): void => {
		if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return;
		if (ts.isNewExpression(node) && node.expression.getText(tree) === 'Error') return;
		if (ts.isStringLiteralLike(node) && isText(node.text)) out.add(node.text);
		ts.forEachChild(node, visit);
	};
	const tree = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
	visit(tree);
	return [...out];
}

const texts = new Map(files.flatMap((f) => textsOf(f).map((s) => [s, f] as const)));

it('her metnin İngilizcesi vardır', () => {
	expect([...texts].filter(([s]) => !(s in EN)).map(([s, f]) => `${f}: ${s}`)).toEqual([]);
});
it('yer tutucular iki dilde aynıdır', () => {
	const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
	expect(Object.entries(EN).filter(([tr, en]) => holes(tr) !== holes(en))).toEqual([]);
});
it('kullanılmayan çeviri yoktur', () => {
	expect(Object.keys(EN).filter((s) => !texts.has(s))).toEqual([]);
});

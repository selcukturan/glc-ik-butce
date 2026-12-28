import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Geçişler yalnızca _journal.json'daki kayıtlara göre uygulanır: kayda girmeyen bir SQL dosyası sessizce atlanır, dosyası
// silinen bir kayıt ise canlıda uygulamanın açılmasını engeller.
const journal = JSON.parse(readFileSync('drizzle/meta/_journal.json', 'utf8')) as { entries: { idx: number; when: number; tag: string }[] };

describe('drizzle geçişleri', () => {
	it('her SQL dosyası kayıtta, her kaydın SQL dosyası var', () => {
		const files = readdirSync('drizzle').filter((name) => name.endsWith('.sql'));
		expect(files.sort()).toEqual(journal.entries.map((entry) => `${entry.tag}.sql`).sort());
	});

	it('sıra numaraları kesintisiz, zamanlar artan (eski tarihli geçiş uygulanmaz)', () => {
		const { entries } = journal;
		expect(entries.map((entry) => entry.idx)).toEqual(entries.map((_, i) => i));
		for (let i = 1; i < entries.length; i++) expect(entries[i].when).toBeGreaterThan(entries[i - 1].when);
	});
});

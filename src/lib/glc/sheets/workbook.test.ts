import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { BONUS_SCREEN } from './definitions.js';
import { screenSheets, writeWorkbook } from './workbook.js';

// Altyapının XLSX okuyucusu hata metnini arayüz dilinden alır; burada gerekmez
vi.mock('#lib/app/localization/index.js', () => ({ t: (k: string) => k }));

describe('çok sayfalı XLSX', () => {
	const period = { firstMonth: 202709, lastMonth: 202812 };
	it('şablonda dönemin ayları ve açıklama sayfası vardır', () => {
		const [notes, sheet] = screenSheets(BONUS_SCREEN, period, {}, null);
		expect(notes.name).toBe('Açıklama');
		expect(sheet.columns.map((c) => c.header).slice(-16)[0]).toBe('09.2027');
		expect(sheet.columns.some((c) => c.header === 'No')).toBe(false);
	});
	it('dışa aktarmada kayıt kimliği yazılır, dosya geçerli bir ZIP olur', async () => {
		const sheets = screenSheets(
			BONUS_SCREEN,
			period,
			{ companies: [{ value: 'Örnek, A.Ş. & <Co>', label: '' }] },
			{ bonus: [{ id: '7', m202709: 1250.5, net: true, method: 'Dağıtım' }] }
		);
		expect(sheets[1].rows[0][0]).toBe(7);
		expect(sheets[1].rows[0]).toContain('Net');
		const path = join(mkdtempSync(join(tmpdir(), 'glc-')), 'x.xlsx');
		writeFileSync(path, await writeWorkbook(sheets));
		const list = execFileSync('unzip', ['-t', path], { encoding: 'utf8' });
		expect(list).toContain('No errors detected');
		expect(execFileSync('unzip', ['-p', path, 'xl/worksheets/sheet3.xml'], { encoding: 'utf8' })).toContain('Örnek, A.Ş. &amp; &lt;Co&gt;');
	});
});

import { describe, expect, it } from 'vitest';
import { entry, extra, inputOf, person, run, T, total, wage } from './fixtures/build.js';
import { previewEntry } from './preview.js';
import type { EngineEntry } from './types.js';

const people = [person(1), person(2), person(3, { jobTypeId: 9 }), person(4, { workTypeId: 77 }), person(5, { hireDate: '2026-06-01' }), person(6, { companyId: 'c2' })];
const wages = people.map((p) => wage(p.id, 60_000));
const raises = [{ month: 202601, jobId: null, recurring: 100_000, extra: 250_000 }];

/** Önizleme, girişin eklendiği hesapla aynı tutarı göstermeli */
function check(e: EngineEntry, item: number) {
	const input = inputOf({ persons: people, entries: wages, raises });
	const preview = previewEntry(input, e)!;
	const result = run({ ...input, entries: [...wages, e] });
	for (const x of preview.included) expect(x.value / 100).toBe(total(result.people[x.index].lines, { month: preview.month, item }));
	return preview;
}

describe('giriş önizlemesi', () => {
	it('dağıtım: zamlı toplam bölünür; hariç tutulan ve o ay çalışmayan nedeniyle görünür, kapsam dışı görünmez', () => {
		const p = check(extra(T.misc, { 202603: 1_000 }, { method: 'distribute', scope: { companyId: 'c1' }, excludePersons: [2] }), T.misc);
		expect(p.month).toBe(202603);
		expect(p.included.map((x) => x.value)).toEqual([41_666, 41_666, 41_668]);
		expect(p.excluded).toEqual([
			{ index: 1, reason: 'excluded' },
			{ index: 4, reason: 'inactive' }
		]);
	});
	it('yinelenen: kişiye özel girişi olan hariç kalır', () => {
		const own = entry({ paymentTypeId: T.road, scope: { personId: 1 }, amount: 500_000 });
		const e = entry({ paymentTypeId: T.road, scope: { companyId: 'c1' }, method: 'unit', amount: 300_000 });
		const p = previewEntry(inputOf({ persons: people, entries: [...wages, own], raises }), e)!;
		expect(p.excluded[0]).toEqual({ index: 0, reason: 'other_entry' });
		expect(p.included[0]).toEqual({ index: 1, value: 330_000 });
	});
	it('fazla mesai: saat bölünür, kapalı görev tipi ve çalışma şekli hariç kalır', () => {
		const e = entry({
			kind: 'overtime',
			paymentTypeId: T.overtime,
			startMonth: null,
			overtimeType: 'weekday',
			hoursTotal: true,
			months: { 202602: 1_000 },
			scope: { companyId: 'c1' }
		});
		const p = previewEntry(inputOf({ persons: people, entries: wages, noBulkOvertime: [77] }), e)!;
		expect(p.included).toEqual([
			{ index: 0, value: 500 },
			{ index: 1, value: 500 }
		]);
		expect(p.excluded.map((x) => x.reason)).toEqual(['closed', 'work_type', 'inactive']);
	});
	it('hesaplanan aylara düşmeyen giriş', () => {
		expect(previewEntry(inputOf({ persons: people, entries: wages }), extra(T.misc, { 202501: 5 }))).toBeNull();
	});
});

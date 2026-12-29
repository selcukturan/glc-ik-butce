import { amountIn, inScope, matches, ratesFor, shareAmount } from './allocate.js';
import { prepareBudget } from './budget.js';
import type { YM } from './month.js';
import type { BudgetInput, EngineEntry } from './types.js';

export type ExcludeReason = 'excluded' | 'closed' | 'work_type' | 'other_entry' | 'inactive';

export interface EntryPreview {
	/** Girişin tutar yazdığı ilk ay */
	month: YM;
	/** Kişinin sırası → o ayın tam ay tutarı (zamlı; kuruş) ya da saati (yüzde biri) */
	included: { index: number; value: number }[];
	excluded: { index: number; reason: ExcludeReason }[];
}

/** Bir girişin kime ne kadar yazılacağı ve kapsamda olup kimin hariç kaldığı. Kaydetmeden önce gösterilir. */
export function previewEntry(input: BudgetInput, e: EngineEntry): EntryPreview | null {
	const types = new Map(input.types.map((t) => [t.id, t]));
	const type = types.get(e.paymentTypeId)!;
	const rest = input.entries.filter(
		(x) => x.id !== e.id && x.kind === 'recurring' && (x.paymentTypeId === e.paymentTypeId || types.get(x.paymentTypeId)?.kind === 'wage')
	);
	const budget = prepareBudget({ ...input, entries: [...rest, e], limitYearlyOvertime: false });
	const k = budget.months.findIndex((m) => amountIn(e, m) !== 0);
	if (k < 0) return null;
	const month = budget.months[k];
	const active = new Set(budget.activeIn(k).map((a) => a.index));
	const out: EntryPreview = { month, included: [], excluded: [] };
	const list: number[] = [];
	input.persons.forEach((p, index) => {
		if (!inScope(p, e.scope)) return;
		const no = (reason: ExcludeReason) => void out.excluded.push({ index, reason });
		if (!active.has(index)) return no('inactive');
		if (!matches(p, e, type, input.noBulkOvertime)) {
			if (e.excludePersons.includes(p.id) || e.excludeJobTypes.includes(p.jobTypeId) || e.excludeJobs.includes(p.jobId)) return no('excluded');
			return no(type.closedJobTypes.includes(p.jobTypeId) ? 'closed' : 'work_type');
		}
		if (e.kind === 'recurring' && budget.winner(index, e.paymentTypeId, month)?.id !== e.id) return no('other_entry');
		list.push(index);
	});
	const amount = amountIn(e, month);
	const total = e.kind === 'unassigned' ? amount * e.people : e.method === 'distribute' ? amount : null;
	list.forEach((index, at) => {
		if (e.kind === 'overtime') return out.included.push({ index, value: budget.hoursOf(index)?.[e.overtimeType!]?.[k] ?? 0 });
		const rates = ratesFor(input.raises, input.persons[index].jobId, e.kind === 'recurring' ? 'recurring' : 'extra', month, e.raiseAfter);
		const value = shareAmount(total === null ? { total: amount, count: 1, at: 0 } : { total, count: list.length, at }, rates);
		out.included.push({ index, value: e.daily ? value * (input.workdays[month] ?? 0) : value });
	});
	return out;
}

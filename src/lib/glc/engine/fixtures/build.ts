import { prepareBudget } from '../budget.js';
import type { BudgetInput, EngineEntry, EnginePaymentType, EnginePerson, Line } from '../types.js';
import { FULL_TIME, LEGAL_2026 } from './legal-2026.js';

/** Testler için kısa kurucular; bütün kişiler uydurmadır. */
export const T = { wage: 1, bonus: 2, overtime: 3, meal: 4, health: 5, severance: 6, notice: 7, misc: 8, leave: 9, road: 10 };

const type = (id: number, kind: EnginePaymentType['kind'], o: Partial<EnginePaymentType> = {}): EnginePaymentType => ({
	id,
	kind,
	group: 'extra',
	sgk: 'taxed',
	tax: 'taxed',
	stamp: 'taxed',
	prorated: false,
	carries: false,
	closedJobTypes: [],
	...o
});

export const TYPES: EnginePaymentType[] = [
	type(T.wage, 'wage', { group: 'recurring', prorated: true }),
	type(T.bonus, 'bonus', { carries: true }),
	type(T.overtime, 'overtime', { closedJobTypes: [9] }),
	type(T.meal, 'meal', { group: 'recurring', prorated: true, sgk: 'limit', tax: 'limit', stamp: 'limit' }),
	type(T.health, 'health', { group: 'recurring', sgk: 'limit', tax: 'deduct' }),
	type(T.severance, 'severance', { sgk: 'exempt', tax: 'limit' }),
	type(T.notice, 'other', { sgk: 'exempt' }),
	type(T.misc, 'other'),
	type(T.leave, 'other'),
	type(T.road, 'other', { group: 'recurring', prorated: true })
];

export const person = (id: number, o: Partial<EnginePerson> = {}): EnginePerson => ({
	id,
	companyId: 'c1',
	organizationId: 1,
	jobId: 1,
	jobTypeId: 1,
	classId: 1,
	workTypeId: FULL_TIME,
	hireDate: '2020-01-01',
	exitDate: null,
	partRatio: 1_000_000,
	splits: [{ costCenterId: 1, rate: 1_000_000 }],
	taxBase: 0,
	carry1: 0,
	carry2: 0,
	away: [],
	incentives: [],
	...o
});

let nextId = 1;
export const entry = (o: Partial<EngineEntry> & Pick<EngineEntry, 'paymentTypeId'>): EngineEntry => ({
	id: nextId++,
	kind: 'recurring',
	scope: {},
	excludeJobTypes: [],
	excludeJobs: [],
	excludePersons: [],
	includePersons: [],
	method: 'person',
	net: false,
	startMonth: 202601,
	amount: 0,
	daily: false,
	months: {},
	annual: null,
	people: 0,
	overtimeType: null,
	hoursTotal: false,
	weighted: false,
	raiseAfter: null,
	fromPayroll: false,
	...o
});

/** TL ile yazılır: wage(1, 100_000) */
export const wage = (personId: number, tl: number, o: Partial<EngineEntry> = {}) =>
	entry({ paymentTypeId: T.wage, scope: { personId }, amount: Math.round(tl * 100), ...o });

export const extra = (paymentTypeId: number, months: Record<number, number>, o: Partial<EngineEntry> = {}) =>
	entry({
		kind: 'extra',
		paymentTypeId,
		startMonth: null,
		months: Object.fromEntries(Object.entries(months).map(([m, v]) => [m, Math.round(v * 100)])),
		...o
	});

const ITEMS = ['sgk', 'unemployment', 'i:treasury', 'i:disabled', 'i:rd_sgk', 'i:rd_tax', 'i:rd_stamp', 'i:min_wage', 'i:employment'];
/** Ödeme türü kendi kimliğiyle, paylar 101'den başlayarak */
export const itemId = (key: string) => (key.startsWith('p:') ? Number(key.slice(2)) : 101 + ITEMS.indexOf(key));

type Given = Partial<BudgetInput> & Pick<BudgetInput, 'persons' | 'entries'>;
export const inputOf = (o: Given): BudgetInput => ({
	firstMonth: 202601,
	lastMonth: 202612,
	followingYears: 0,
	legal: () => LEGAL_2026,
	workdays: {},
	types: TYPES,
	raises: [],
	noBulkOvertime: [],
	weights: [],
	limitYearlyOvertime: false,
	incentives: [{ companyId: 'c1', kind: 'treasury', value: 20_000, from: '2026-01-01', to: null }],
	resolve: (item) => ({ id: itemId(item), budgetCodeId: 1 }),
	inflation: () => 0,
	...o
});
export function run(o: Given) {
	const input = inputOf(o);
	const budget = prepareBudget(input);
	const people = input.persons.map((_, i) => budget.person(i));
	const loose = budget.unassigned();
	const lines = [...people.flatMap((p) => p.lines), ...loose];
	return { budget, people, loose, lines, warnings: [...budget.warnings, ...people.flatMap((p) => p.warnings)] };
}

/** TL toplamı */
export const total = (lines: Line[], where: { month?: number; year?: number; item?: number; cc?: number } = {}) =>
	lines
		.filter(
			(l) =>
				(where.month === undefined || l.month === where.month) &&
				(where.year === undefined || Math.floor(l.month / 100) === where.year) &&
				(where.item === undefined || l.item === where.item) &&
				(where.cc === undefined || l.costCenterId === where.cc)
		)
		.reduce((a, l) => a + l.amount, 0) / 100;

import { sql } from 'drizzle-orm';
import {
	bigint,
	boolean,
	check,
	date,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid,
	type AnyPgColumn
} from 'drizzle-orm/pg-core';

// Tutarlar kuruş (bigint), oranlar milyonda bir, saatler yüzde bir tam sayıdır. Aylar yyyyaa: 202709.

const id = () => integer().primaryKey().generatedAlwaysAsIdentity();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const money = (name: string) => bigint(name, { mode: 'number' });

// ------------------------------------------------------------------ Tanımlar

export const companies = pgTable('companies', {
	id: uuid().primaryKey().defaultRandom(),
	code: text().unique(),
	name: text().notNull().unique(), // XLSX şablonları şirkete adıyla bağlanır
	manufacturing: boolean().notNull().default(false), // imalatta Hazine teşvikinin puanı farklıdır
	treasuryIncentive: boolean('treasury_incentive').notNull().default(true),
	active: boolean().notNull().default(true),
	createdBy: text('created_by').notNull(), // PocketBase sys_users.id
	createdAt: createdAt()
});

export const organizations = pgTable(
	'organizations',
	{
		id: id(),
		companyId: uuid('company_id')
			.notNull()
			.references(() => companies.id),
		name: text().notNull()
	},
	(t) => [unique('organizations_name_unique').on(t.companyId, t.name)]
);

export const costCenters = pgTable(
	'cost_centers',
	{
		id: id(),
		companyId: uuid('company_id')
			.notNull()
			.references(() => companies.id),
		code: text().notNull(),
		name: text().notNull()
	},
	(t) => [unique('cost_centers_code_unique').on(t.companyId, t.code)]
);

export const jobTypes = pgTable('job_types', { id: id(), name: text().notNull().unique() });

export const jobs = pgTable('jobs', {
	id: id(),
	name: text().notNull().unique(),
	jobTypeId: integer('job_type_id')
		.notNull()
		.references(() => jobTypes.id)
});

export const personnelClasses = pgTable('personnel_classes', { id: id(), name: text().notNull().unique() });

export const workTypes = pgTable('work_types', {
	id: id(),
	name: text().notNull().unique(),
	bulkOvertime: boolean('bulk_overtime').notNull().default(true) // toplu fazla mesai girişlerinde var mı?
});

export const contractTypes = pgTable('contract_types', { id: id(), name: text().notNull().unique() });

const TREATMENTS = ['taxed', 'exempt', 'limit', 'deduct'] as const;
export const paymentTypes = pgTable('payment_types', {
	id: id(),
	name: text().notNull().unique(),
	kind: text({
		enum: ['wage', 'overtime', 'bonus', 'meal', 'health', 'pension', 'life', 'child', 'nursery', 'severance', 'family', 'other']
	}).notNull(),
	group: text({ enum: ['recurring', 'extra'] }).notNull(),
	sgk: text({ enum: TREATMENTS }).notNull(),
	tax: text({ enum: TREATMENTS }).notNull(),
	stamp: text({ enum: TREATMENTS }).notNull(),
	prorated: boolean().notNull(),
	carries: boolean().notNull(),
	closedJobTypes: integer('closed_job_types').array().notNull().default([])
});

// ------------------------------------------------------------------ Muhasebe ve bütçe kodları

export const accountCodes = pgTable('account_codes', { id: id(), code: text().notNull().unique(), name: text().notNull() });
export const budgetCodes = pgTable('budget_codes', { id: id(), code: text().notNull().unique(), name: text().notNull() });

/** item: 'p:12' ödeme türü, 'sgk', 'unemployment', 'incentive'. Boş maliyet merkezi ve sınıf herkes demektir. */
export const accountMappings = pgTable(
	'account_mappings',
	{
		id: id(),
		item: text().notNull(),
		costCenterId: integer('cost_center_id').references(() => costCenters.id),
		classId: integer('class_id').references(() => personnelClasses.id),
		accountCodeId: integer('account_code_id')
			.notNull()
			.references(() => accountCodes.id),
		budgetCodeId: integer('budget_code_id')
			.notNull()
			.references(() => budgetCodes.id)
	},
	(t) => [unique('account_mappings_unique').on(t.item, t.costCenterId, t.classId).nullsNotDistinct()]
);

// ------------------------------------------------------------------ Yasal tutarlar

const validity = () => ({ validFrom: date('valid_from').notNull(), validTo: date('valid_to'), source: text() });

/** Birim anahtardan bellidir (sheets/legal.ts): kuruş, milyonda bir ya da saatin yüzde biri */
export const legalValues = pgTable('legal_values', { id: id(), key: text().notNull(), value: money('value').notNull(), ...validity() }, (t) => [
	unique('legal_values_unique').on(t.key, t.validFrom)
]);

export const sgkRates = pgTable(
	'sgk_rates',
	{
		id: id(),
		workTypeId: integer('work_type_id')
			.notNull()
			.references(() => workTypes.id),
		employee: integer(),
		employeeUnemployment: integer('employee_unemployment'),
		employer: integer(),
		employerUnemployment: integer('employer_unemployment'),
		...validity()
	},
	(t) => [unique('sgk_rates_unique').on(t.workTypeId, t.validFrom)]
);

export const taxBrackets = pgTable('tax_brackets', { id: id(), upTo: money('up_to'), rate: integer().notNull(), ...validity() }, (t) => [
	unique('tax_brackets_unique').on(t.validFrom, t.upTo).nullsNotDistinct()
]);

export const INCENTIVES = ['treasury', 'treasury_mfg', 'min_wage', 'disabled', 'rd_sgk', 'rd_stamp', 'rd_tax', 'employment'] as const;

/** Şirket boşsa bütün şirketler. value: puan ve oranda milyonda bir, asgari ücret desteğinde gün başına kuruş */
export const incentives = pgTable(
	'incentives',
	{
		id: id(),
		kind: text({ enum: INCENTIVES }).notNull(),
		companyId: uuid('company_id').references(() => companies.id),
		open: boolean().notNull(),
		value: money('value'),
		...validity()
	},
	(t) => [unique('incentives_unique').on(t.kind, t.companyId, t.validFrom).nullsNotDistinct()]
);

// ------------------------------------------------------------------ Bütçe dönemi, senaryo, versiyon

export const budgetPeriods = pgTable(
	'budget_periods',
	{
		id: id(),
		name: text().notNull().unique(),
		lastPayrollMonth: integer('last_payroll_month').notNull(),
		firstMonth: integer('first_month').notNull(),
		lastMonth: integer('last_month').notNull(),
		createdAt: createdAt()
	},
	(t) => [check('budget_periods_months_check', sql`${t.firstMonth} <= ${t.lastMonth} and ${t.lastPayrollMonth} < ${t.firstMonth}`)]
);

export const scenarios = pgTable(
	'scenarios',
	{
		id: id(),
		periodId: integer('period_id')
			.notNull()
			.references(() => budgetPeriods.id, { onDelete: 'cascade' }),
		name: text().notNull()
	},
	(t) => [unique('scenarios_name_unique').on(t.periodId, t.name)]
);

export const VERSION_STATUS = ['draft', 'prepared', 'published', 'archived'] as const;
export const versions = pgTable(
	'versions',
	{
		id: id(),
		scenarioId: integer('scenario_id')
			.notNull()
			.references(() => scenarios.id, { onDelete: 'cascade' }),
		no: integer().notNull(),
		note: text(),
		status: text({ enum: VERSION_STATUS }).notNull().default('draft'),
		/** Hesaptan sonra girdi değişti mi? Hesaplanmamış versiyon da eskidir. */
		stale: boolean().notNull().default(true),
		limitYearlyOvertime: boolean('limit_yearly_overtime').notNull().default(false),
		preparedBy: text('prepared_by'),
		preparedAt: timestamp('prepared_at', { withTimezone: true }),
		publishedBy: text('published_by'),
		publishedAt: timestamp('published_at', { withTimezone: true }),
		rejectReason: text('reject_reason'),
		/** Saklama süresi dolunca kişilerden arındırıldı */
		anonymizedAt: timestamp('anonymized_at', { withTimezone: true }),
		createdBy: text('created_by').notNull(),
		createdAt: createdAt()
	},
	(t) => [unique('versions_no_unique').on(t.scenarioId, t.no)]
);

const versionId = () =>
	integer('version_id')
		.notNull()
		.references(() => versions.id, { onDelete: 'cascade' });

// ------------------------------------------------------------------ Versiyonun girdileri

const DEFAULT_RATIO = 1_000_000;

export const persons = pgTable(
	'persons',
	{
		id: id(),
		versionId: versionId(),
		companyId: uuid('company_id')
			.notNull()
			.references(() => companies.id),
		code: text().notNull(), // sicil no; yeni kişide YENI-0001
		name: text().notNull(),
		hireDate: date('hire_date').notNull(),
		exitDate: date('exit_date'),
		exitReason: text('exit_reason'),
		organizationId: integer('organization_id')
			.notNull()
			.references(() => organizations.id),
		costCenter1Id: integer('cost_center1_id')
			.notNull()
			.references(() => costCenters.id),
		rate1: integer().notNull().default(DEFAULT_RATIO),
		costCenter2Id: integer('cost_center2_id').references(() => costCenters.id),
		rate2: integer(),
		costCenter3Id: integer('cost_center3_id').references(() => costCenters.id),
		rate3: integer(),
		jobId: integer('job_id')
			.notNull()
			.references(() => jobs.id),
		jobTypeId: integer('job_type_id')
			.notNull()
			.references(() => jobTypes.id),
		classId: integer('class_id')
			.notNull()
			.references(() => personnelClasses.id),
		workTypeId: integer('work_type_id')
			.notNull()
			.references(() => workTypes.id),
		contractTypeId: integer('contract_type_id').references(() => contractTypes.id),
		weeklyHours: integer('weekly_hours').notNull().default(4500),
		partRatio: integer('part_ratio').notNull().default(DEFAULT_RATIO),
		/** İcmalden: ilk hesaplama ayından önce biriken vergi matrahı ve devreden SGK matrahı. Boşsa tahmin edilir. */
		taxBase: money('tax_base'),
		carry1: money('carry1').notNull().default(0),
		carry2: money('carry2').notNull().default(0),
		/** Bordro icmalinin bilgi amaçlı tutarları: alan → kuruş (sheets/payroll.ts) */
		payroll: jsonb().$type<Record<string, number>>()
	},
	(t) => [unique('persons_code_unique').on(t.versionId, t.companyId, t.code)]
);

const personId = () =>
	integer('person_id')
		.notNull()
		.references(() => persons.id, { onDelete: 'cascade' });

/** Bütçe dışı kişiler. Dönüşteki ücret ve diğer ödemeler `entries` içinde source = 'return' olarak durur. */
export const absences = pgTable(
	'absences',
	{
		id: id(),
		versionId: versionId(),
		personId: personId(),
		reason: text({ enum: ['unpaid_leave', 'zero_wage', 'left'] }).notNull(),
		startDate: date('start_date').notNull(),
		returnDate: date('return_date'),
		net: boolean(),
		wage: money('wage'),
		/** İcmalden gelen kayıt icmalle birlikte silinir ve yeniden yazılır; elle girilen ya da değiştirilen kalır */
		source: text({ enum: ['manual', 'payroll'] })
			.notNull()
			.default('manual')
	},
	(t) => [unique('absences_unique').on(t.personId, t.startDate)]
);

export const absencePayments = pgTable(
	'absence_payments',
	{
		id: id(),
		versionId: versionId(),
		personId: personId(),
		paymentTypeId: integer('payment_type_id')
			.notNull()
			.references(() => paymentTypes.id),
		net: boolean().notNull(),
		amount: money('amount').notNull()
	},
	(t) => [unique('absence_payments_unique').on(t.personId, t.paymentTypeId)]
);

export const ENTRY_KINDS = ['recurring', 'meal', 'insurance', 'overtime', 'bonus', 'extra', 'unassigned'] as const;

/** Bütün ödeme girişleri: kapsam (hepsine uyan kişiler), hariç tutulanlar, hesaplama şekli ve tutar */
export const entries = pgTable(
	'entries',
	{
		id: id(),
		versionId: versionId(),
		kind: text({ enum: ENTRY_KINDS }).notNull(),
		paymentTypeId: integer('payment_type_id')
			.notNull()
			.references(() => paymentTypes.id),
		personId: integer('person_id').references(() => persons.id, { onDelete: 'cascade' }),
		companyId: uuid('company_id').references(() => companies.id),
		organizationId: integer('organization_id').references(() => organizations.id),
		costCenterId: integer('cost_center_id').references(() => costCenters.id),
		classId: integer('class_id').references(() => personnelClasses.id),
		jobId: integer('job_id').references(() => jobs.id),
		jobTypeId: integer('job_type_id').references(() => jobTypes.id),
		excludeJobTypes: integer('exclude_job_types').array().notNull().default([]),
		excludeJobs: integer('exclude_jobs').array().notNull().default([]),
		excludePersons: integer('exclude_persons').array().notNull().default([]),
		includePersons: integer('include_persons').array().notNull().default([]),
		method: text({ enum: ['person', 'distribute', 'unit'] })
			.notNull()
			.default('person'),
		net: boolean().notNull().default(false),
		startMonth: integer('start_month'),
		amount: money('amount').notNull().default(0),
		familyAmount: money('family_amount').notNull().default(0), // sigortada eş ve çocuk primi
		daily: boolean().notNull().default(false), // yemek: günlük tutar
		months: jsonb().$type<Record<string, number>>().notNull().default({}), // ay → kuruş ya da saatin yüzde biri
		annualYear: integer('annual_year'),
		annualAmount: money('annual_amount'),
		people: integer(), // kişisi belli olmayanlarda kişi sayısı
		overtimeType: text('overtime_type', { enum: ['extra_hours', 'weekday', 'weekend', 'holiday'] }),
		hoursTotal: boolean('hours_total').notNull().default(false),
		weighted: boolean().notNull().default(false),
		/** İcmalden taşınan, kontrol bekleyen */
		pending: boolean().notNull().default(false),
		source: text({ enum: ['manual', 'payroll', 'upload'] })
			.notNull()
			.default('manual'),
		/** İcmalde tam tutar boştu, ödenen güne göre hesaplandı */
		estimated: boolean().notNull().default(false),
		/** Aynı yüklemenin satırları: topluca geri alınır */
		batch: text(),
		createdAt: createdAt()
	},
	(t) => [index('entries_version_idx').on(t.versionId, t.kind), index('entries_person_idx').on(t.personId)]
);

export const raises = pgTable(
	'raises',
	{
		id: id(),
		versionId: versionId(),
		month: integer().notNull(),
		jobId: integer('job_id').references(() => jobs.id), // boşsa genel oran
		recurring: integer(),
		extra: integer()
	},
	(t) => [unique('raises_unique').on(t.versionId, t.month, t.jobId).nullsNotDistinct()]
);

export const workdays = pgTable('workdays', { id: id(), versionId: versionId(), month: integer().notNull(), days: integer().notNull(), note: text() }, (t) => [
	unique('workdays_unique').on(t.versionId, t.month)
]);

export const overtimeWeights = pgTable(
	'overtime_weights',
	{
		id: id(),
		versionId: versionId(),
		jobId: integer('job_id').references(() => jobs.id),
		personId: integer('person_id').references(() => persons.id, { onDelete: 'cascade' }),
		value: integer().notNull()
	},
	(t) => [unique('overtime_weights_unique').on(t.versionId, t.jobId, t.personId).nullsNotDistinct()]
);

export const inflationRates = pgTable(
	'inflation_rates',
	{
		id: id(),
		versionId: versionId(),
		budgetCodeId: integer('budget_code_id')
			.notNull()
			.references(() => budgetCodes.id),
		/** Bütçe yılından sonraki 1-4. yıl */
		rates: jsonb().$type<Record<string, number>>().notNull()
	},
	(t) => [unique('inflation_rates_unique').on(t.versionId, t.budgetCodeId)]
);

/** Resmi tutarı açıklanmamış yıl için tahmini artış */
export const legalEstimates = pgTable('legal_estimates', { id: id(), versionId: versionId(), year: integer().notNull(), rate: integer().notNull() }, (t) => [
	unique('legal_estimates_unique').on(t.versionId, t.year)
]);

export const personIncentives = pgTable(
	'person_incentives',
	{
		id: id(),
		versionId: versionId(),
		personId: personId(),
		kind: text({ enum: INCENTIVES }).notNull(),
		until: date(),
		rdTime: integer('rd_time'),
		education: integer()
	},
	(t) => [unique('person_incentives_unique').on(t.personId, t.kind)]
);

// ------------------------------------------------------------------ Hesap ve sonuç

export const calcRuns = pgTable(
	'calc_runs',
	{
		id: id(),
		versionId: versionId(),
		status: text({ enum: ['running', 'done', 'failed'] }).notNull(),
		progress: integer().notNull().default(0),
		total: integer().notNull().default(0),
		lineCount: integer('line_count'),
		error: text(),
		warnings: jsonb().$type<Record<string, unknown>[]>().notNull().default([]),
		userId: text('user_id').notNull(),
		startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
		finishedAt: timestamp('finished_at', { withTimezone: true })
	},
	// Bir versiyonda aynı anda tek hesap
	(t) => [
		uniqueIndex('calc_runs_running_unique')
			.on(t.versionId)
			.where(sql`${t.status} = 'running'`)
	]
);

/** Hesap anındaki eşlemenin kopyası: kodlar sonradan değişse de versiyonun sonucu değişmez */
export const resultItems = pgTable('result_items', {
	id: id(),
	versionId: versionId(),
	item: text().notNull(),
	name: text().notNull(),
	accountCode: text('account_code').notNull(),
	accountName: text('account_name').notNull(),
	budgetCode: text('budget_code').notNull(),
	budgetName: text('budget_name').notNull()
});

export const resultRules = pgTable('result_rules', { id: id(), versionId: versionId(), rule: text().notNull() });

// Sonuç satırlarında yabancı anahtar yalnızca versiyondadır: milyonlarca satır tek hesapta yazılır
export const resultLines = pgTable(
	'result_lines',
	{
		versionId: versionId(),
		personId: integer('person_id'), // kişisi belli olmayan ödemede boş
		month: integer().notNull(),
		costCenterId: integer('cost_center_id').notNull(),
		itemId: integer('item_id').notNull(),
		ruleId: integer('rule_id').notNull(),
		amount: money('amount').notNull()
	},
	(t) => [index('result_lines_person_idx').on(t.versionId, t.personId, t.month)]
);

export const resultMonths = pgTable(
	'result_months',
	{
		versionId: versionId(),
		personId: integer('person_id').notNull(),
		month: integer().notNull(),
		days: integer().notNull(),
		sgkBase: money('sgk_base').notNull(),
		carryNew: money('carry_new').notNull(),
		carryUsed: money('carry_used').notNull(),
		cost: money('cost').notNull()
	},
	(t) => [primaryKey({ columns: [t.versionId, t.personId, t.month] })]
);

/** Rapor ve aktarımın kaynağı: kişi bilgisi içermez. people kişi sayısının milyonda biridir (bölünmüş kişi oranınca sayılır). */
export const resultSummary = pgTable(
	'result_summary',
	{
		versionId: versionId(),
		month: integer().notNull(),
		costCenterId: integer('cost_center_id').notNull(),
		itemId: integer('item_id').notNull(),
		amount: money('amount').notNull(),
		people: money('people').notNull()
	},
	(t) => [primaryKey({ columns: [t.versionId, t.month, t.costCenterId, t.itemId] })]
);

/** Aylık kişi sayısı: çalışma şekli ve sözleşme türüne göre */
export const resultHeads = pgTable(
	'result_heads',
	{
		versionId: versionId(),
		month: integer().notNull(),
		costCenterId: integer('cost_center_id').notNull(),
		workTypeId: integer('work_type_id').notNull(),
		contractTypeId: integer('contract_type_id'),
		people: money('people').notNull()
	},
	(t) => [index('result_heads_idx').on(t.versionId, t.month)]
);

// ------------------------------------------------------------------ Yetki kapsamı, ayar, kayıt

/** Kullanıcının görebildiği veri. Satırı olmayan kullanıcı hiçbir bütçe verisi görmez; iki alan da boşsa hepsini görür. */
export const userScopes = pgTable(
	'user_scopes',
	{
		id: id(),
		userId: text('user_id').notNull(),
		companyId: uuid('company_id').references(() => companies.id, { onDelete: 'cascade' }),
		costCenterId: integer('cost_center_id').references((): AnyPgColumn => costCenters.id, { onDelete: 'cascade' })
	},
	(t) => [unique('user_scopes_unique').on(t.userId, t.companyId, t.costCenterId).nullsNotDistinct()]
);

/** Kullanıcının üzerinde çalıştığı versiyon */
export const userVersions = pgTable('user_versions', {
	userId: text('user_id').primaryKey(),
	versionId: versionId()
});

export const glcSettings = pgTable('glc_settings', { key: text().primaryKey(), value: jsonb().notNull() });

/** Şirketin kendi icmalindeki başlık → uygulamadaki alan. Bir kez yapılır, sonraki yüklemelerde kullanılır. */
export const payrollColumns = pgTable('payroll_columns', { id: id(), header: text().notNull().unique(), target: text().notNull() });

// Kim, neyi, ne zaman değiştirdi ya da indirdi. Yalnızca eklenir; değişiklikle aynı transaction içinde yazılır (bkz. server/audit.ts)
export const auditLog = pgTable(
	'audit_log',
	{
		id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
		tableName: text('table_name').notNull(),
		recordId: text('record_id').notNull(),
		action: text({ enum: ['create', 'update', 'delete', 'download'] }).notNull(),
		before: jsonb().$type<Record<string, unknown>>(), // güncellemede yalnızca değişen alanlar
		after: jsonb().$type<Record<string, unknown>>(),
		userId: text('user_id').notNull(), // PocketBase sys_users.id
		createdAt: createdAt()
	},
	(table) => [
		index('audit_log_record_idx').on(table.tableName, table.recordId),
		check('audit_log_action_check', sql`${table.action} in ('create', 'update', 'delete', 'download')`)
	]
);

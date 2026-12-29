CREATE TABLE "absence_payments" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "absence_payments_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"version_id" integer NOT NULL,
	"person_id" integer NOT NULL,
	"payment_type_id" integer NOT NULL,
	"net" boolean NOT NULL,
	"amount" bigint NOT NULL,
	CONSTRAINT "absence_payments_unique" UNIQUE("person_id","payment_type_id")
);
--> statement-breakpoint
CREATE TABLE "absences" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "absences_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"version_id" integer NOT NULL,
	"person_id" integer NOT NULL,
	"reason" text NOT NULL,
	"start_date" date NOT NULL,
	"return_date" date,
	"net" boolean,
	"wage" bigint,
	CONSTRAINT "absences_unique" UNIQUE("person_id","start_date")
);
--> statement-breakpoint
CREATE TABLE "account_codes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "account_codes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"code" text NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "account_codes_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "account_mappings" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "account_mappings_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"item" text NOT NULL,
	"cost_center_id" integer,
	"class_id" integer,
	"account_code_id" integer NOT NULL,
	"budget_code_id" integer NOT NULL,
	CONSTRAINT "account_mappings_unique" UNIQUE NULLS NOT DISTINCT("item","cost_center_id","class_id")
);
--> statement-breakpoint
CREATE TABLE "budget_codes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "budget_codes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"code" text NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "budget_codes_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "budget_periods" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "budget_periods_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"last_payroll_month" integer NOT NULL,
	"first_month" integer NOT NULL,
	"last_month" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budget_periods_name_unique" UNIQUE("name"),
	CONSTRAINT "budget_periods_months_check" CHECK ("budget_periods"."first_month" <= "budget_periods"."last_month" and "budget_periods"."last_payroll_month" < "budget_periods"."first_month")
);
--> statement-breakpoint
CREATE TABLE "calc_runs" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "calc_runs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"version_id" integer NOT NULL,
	"status" text NOT NULL,
	"progress" integer DEFAULT 0 NOT NULL,
	"total" integer DEFAULT 0 NOT NULL,
	"line_count" integer,
	"error" text,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"user_id" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "contract_types" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "contract_types_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	CONSTRAINT "contract_types_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "cost_centers" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "cost_centers_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "cost_centers_code_unique" UNIQUE("company_id","code")
);
--> statement-breakpoint
CREATE TABLE "entries" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "entries_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"version_id" integer NOT NULL,
	"kind" text NOT NULL,
	"payment_type_id" integer NOT NULL,
	"person_id" integer,
	"company_id" uuid,
	"organization_id" integer,
	"cost_center_id" integer,
	"class_id" integer,
	"job_id" integer,
	"job_type_id" integer,
	"exclude_job_types" integer[] DEFAULT '{}' NOT NULL,
	"exclude_jobs" integer[] DEFAULT '{}' NOT NULL,
	"exclude_persons" integer[] DEFAULT '{}' NOT NULL,
	"include_persons" integer[] DEFAULT '{}' NOT NULL,
	"method" text DEFAULT 'person' NOT NULL,
	"net" boolean DEFAULT false NOT NULL,
	"start_month" integer,
	"amount" bigint DEFAULT 0 NOT NULL,
	"family_amount" bigint DEFAULT 0 NOT NULL,
	"daily" boolean DEFAULT false NOT NULL,
	"months" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"annual_year" integer,
	"annual_amount" bigint,
	"people" integer,
	"overtime_type" text,
	"hours_total" boolean DEFAULT false NOT NULL,
	"weighted" boolean DEFAULT false NOT NULL,
	"pending" boolean DEFAULT false NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"estimated" boolean DEFAULT false NOT NULL,
	"batch" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "glc_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "incentives" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "incentives_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"kind" text NOT NULL,
	"company_id" uuid,
	"open" boolean NOT NULL,
	"value" bigint,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"source" text,
	CONSTRAINT "incentives_unique" UNIQUE NULLS NOT DISTINCT("kind","company_id","valid_from")
);
--> statement-breakpoint
CREATE TABLE "inflation_rates" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "inflation_rates_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"version_id" integer NOT NULL,
	"budget_code_id" integer NOT NULL,
	"rates" jsonb NOT NULL,
	CONSTRAINT "inflation_rates_unique" UNIQUE("version_id","budget_code_id")
);
--> statement-breakpoint
CREATE TABLE "job_types" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "job_types_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	CONSTRAINT "job_types_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "jobs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"job_type_id" integer NOT NULL,
	CONSTRAINT "jobs_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "legal_estimates" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "legal_estimates_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"version_id" integer NOT NULL,
	"year" integer NOT NULL,
	"rate" integer NOT NULL,
	CONSTRAINT "legal_estimates_unique" UNIQUE("version_id","year")
);
--> statement-breakpoint
CREATE TABLE "legal_values" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "legal_values_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"key" text NOT NULL,
	"value" bigint NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"source" text,
	CONSTRAINT "legal_values_unique" UNIQUE("key","valid_from")
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "organizations_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "organizations_name_unique" UNIQUE("company_id","name")
);
--> statement-breakpoint
CREATE TABLE "overtime_weights" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "overtime_weights_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"version_id" integer NOT NULL,
	"job_id" integer,
	"person_id" integer,
	"value" integer NOT NULL,
	CONSTRAINT "overtime_weights_unique" UNIQUE NULLS NOT DISTINCT("version_id","job_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "payment_types" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "payment_types_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"group" text NOT NULL,
	"sgk" text NOT NULL,
	"tax" text NOT NULL,
	"stamp" text NOT NULL,
	"prorated" boolean NOT NULL,
	"carries" boolean NOT NULL,
	"closed_job_types" integer[] DEFAULT '{}' NOT NULL,
	CONSTRAINT "payment_types_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "payroll_columns" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "payroll_columns_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"header" text NOT NULL,
	"target" text NOT NULL,
	CONSTRAINT "payroll_columns_header_unique" UNIQUE("header")
);
--> statement-breakpoint
CREATE TABLE "person_incentives" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "person_incentives_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"version_id" integer NOT NULL,
	"person_id" integer NOT NULL,
	"kind" text NOT NULL,
	"until" date,
	"rd_time" integer,
	"education" integer,
	CONSTRAINT "person_incentives_unique" UNIQUE("person_id","kind")
);
--> statement-breakpoint
CREATE TABLE "personnel_classes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "personnel_classes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	CONSTRAINT "personnel_classes_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "persons" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "persons_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"version_id" integer NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"hire_date" date NOT NULL,
	"exit_date" date,
	"exit_reason" text,
	"organization_id" integer NOT NULL,
	"cost_center1_id" integer NOT NULL,
	"rate1" integer DEFAULT 1000000 NOT NULL,
	"cost_center2_id" integer,
	"rate2" integer,
	"cost_center3_id" integer,
	"rate3" integer,
	"job_id" integer NOT NULL,
	"job_type_id" integer NOT NULL,
	"class_id" integer NOT NULL,
	"work_type_id" integer NOT NULL,
	"contract_type_id" integer,
	"weekly_hours" integer DEFAULT 4500 NOT NULL,
	"part_ratio" integer DEFAULT 1000000 NOT NULL,
	"tax_base" bigint,
	"carry1" bigint DEFAULT 0 NOT NULL,
	"carry2" bigint DEFAULT 0 NOT NULL,
	"payroll" jsonb,
	CONSTRAINT "persons_code_unique" UNIQUE("version_id","company_id","code")
);
--> statement-breakpoint
CREATE TABLE "raises" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "raises_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"version_id" integer NOT NULL,
	"month" integer NOT NULL,
	"job_id" integer,
	"recurring" integer,
	"extra" integer,
	CONSTRAINT "raises_unique" UNIQUE NULLS NOT DISTINCT("version_id","month","job_id")
);
--> statement-breakpoint
CREATE TABLE "result_heads" (
	"version_id" integer NOT NULL,
	"month" integer NOT NULL,
	"cost_center_id" integer NOT NULL,
	"work_type_id" integer NOT NULL,
	"contract_type_id" integer,
	"people" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "result_items" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "result_items_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"version_id" integer NOT NULL,
	"item" text NOT NULL,
	"name" text NOT NULL,
	"account_code" text NOT NULL,
	"account_name" text NOT NULL,
	"budget_code" text NOT NULL,
	"budget_name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "result_lines" (
	"version_id" integer NOT NULL,
	"person_id" integer,
	"month" integer NOT NULL,
	"cost_center_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"rule_id" integer NOT NULL,
	"amount" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "result_months" (
	"version_id" integer NOT NULL,
	"person_id" integer NOT NULL,
	"month" integer NOT NULL,
	"days" integer NOT NULL,
	"sgk_base" bigint NOT NULL,
	"carry_new" bigint NOT NULL,
	"carry_used" bigint NOT NULL,
	"cost" bigint NOT NULL,
	CONSTRAINT "result_months_version_id_person_id_month_pk" PRIMARY KEY("version_id","person_id","month")
);
--> statement-breakpoint
CREATE TABLE "result_rules" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "result_rules_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"version_id" integer NOT NULL,
	"rule" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "result_summary" (
	"version_id" integer NOT NULL,
	"month" integer NOT NULL,
	"cost_center_id" integer NOT NULL,
	"item_id" integer NOT NULL,
	"amount" bigint NOT NULL,
	"people" bigint NOT NULL,
	CONSTRAINT "result_summary_version_id_month_cost_center_id_item_id_pk" PRIMARY KEY("version_id","month","cost_center_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "scenarios" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "scenarios_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"period_id" integer NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "scenarios_name_unique" UNIQUE("period_id","name")
);
--> statement-breakpoint
CREATE TABLE "sgk_rates" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "sgk_rates_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"work_type_id" integer NOT NULL,
	"employee" integer,
	"employee_unemployment" integer,
	"employer" integer,
	"employer_unemployment" integer,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"source" text,
	CONSTRAINT "sgk_rates_unique" UNIQUE("work_type_id","valid_from")
);
--> statement-breakpoint
CREATE TABLE "tax_brackets" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "tax_brackets_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"up_to" bigint,
	"rate" integer NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"source" text,
	CONSTRAINT "tax_brackets_unique" UNIQUE NULLS NOT DISTINCT("valid_from","up_to")
);
--> statement-breakpoint
CREATE TABLE "user_scopes" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "user_scopes_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"user_id" text NOT NULL,
	"company_id" uuid,
	"cost_center_id" integer,
	CONSTRAINT "user_scopes_unique" UNIQUE NULLS NOT DISTINCT("user_id","company_id","cost_center_id")
);
--> statement-breakpoint
CREATE TABLE "user_versions" (
	"user_id" text PRIMARY KEY NOT NULL,
	"version_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "versions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "versions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"scenario_id" integer NOT NULL,
	"no" integer NOT NULL,
	"note" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"stale" boolean DEFAULT true NOT NULL,
	"limit_yearly_overtime" boolean DEFAULT false NOT NULL,
	"prepared_by" text,
	"prepared_at" timestamp with time zone,
	"published_by" text,
	"published_at" timestamp with time zone,
	"reject_reason" text,
	"anonymized_at" timestamp with time zone,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "versions_no_unique" UNIQUE("scenario_id","no")
);
--> statement-breakpoint
CREATE TABLE "work_types" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "work_types_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"bulk_overtime" boolean DEFAULT true NOT NULL,
	CONSTRAINT "work_types_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "workdays" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "workdays_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"version_id" integer NOT NULL,
	"month" integer NOT NULL,
	"days" integer NOT NULL,
	"note" text,
	CONSTRAINT "workdays_unique" UNIQUE("version_id","month")
);
--> statement-breakpoint
ALTER TABLE "audit_log" DROP CONSTRAINT "audit_log_action_check";--> statement-breakpoint
ALTER TABLE "companies" ALTER COLUMN "code" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "absence_payments" ADD CONSTRAINT "absence_payments_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "absence_payments" ADD CONSTRAINT "absence_payments_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "absence_payments" ADD CONSTRAINT "absence_payments_payment_type_id_payment_types_id_fk" FOREIGN KEY ("payment_type_id") REFERENCES "public"."payment_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "absences" ADD CONSTRAINT "absences_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "absences" ADD CONSTRAINT "absences_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_mappings" ADD CONSTRAINT "account_mappings_cost_center_id_cost_centers_id_fk" FOREIGN KEY ("cost_center_id") REFERENCES "public"."cost_centers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_mappings" ADD CONSTRAINT "account_mappings_class_id_personnel_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."personnel_classes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_mappings" ADD CONSTRAINT "account_mappings_account_code_id_account_codes_id_fk" FOREIGN KEY ("account_code_id") REFERENCES "public"."account_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_mappings" ADD CONSTRAINT "account_mappings_budget_code_id_budget_codes_id_fk" FOREIGN KEY ("budget_code_id") REFERENCES "public"."budget_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calc_runs" ADD CONSTRAINT "calc_runs_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_centers" ADD CONSTRAINT "cost_centers_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_payment_type_id_payment_types_id_fk" FOREIGN KEY ("payment_type_id") REFERENCES "public"."payment_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_cost_center_id_cost_centers_id_fk" FOREIGN KEY ("cost_center_id") REFERENCES "public"."cost_centers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_class_id_personnel_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."personnel_classes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_job_type_id_job_types_id_fk" FOREIGN KEY ("job_type_id") REFERENCES "public"."job_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incentives" ADD CONSTRAINT "incentives_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inflation_rates" ADD CONSTRAINT "inflation_rates_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inflation_rates" ADD CONSTRAINT "inflation_rates_budget_code_id_budget_codes_id_fk" FOREIGN KEY ("budget_code_id") REFERENCES "public"."budget_codes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_job_type_id_job_types_id_fk" FOREIGN KEY ("job_type_id") REFERENCES "public"."job_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "legal_estimates" ADD CONSTRAINT "legal_estimates_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "overtime_weights" ADD CONSTRAINT "overtime_weights_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "overtime_weights" ADD CONSTRAINT "overtime_weights_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "overtime_weights" ADD CONSTRAINT "overtime_weights_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_incentives" ADD CONSTRAINT "person_incentives_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "person_incentives" ADD CONSTRAINT "person_incentives_person_id_persons_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."persons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "persons" ADD CONSTRAINT "persons_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "persons" ADD CONSTRAINT "persons_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "persons" ADD CONSTRAINT "persons_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "persons" ADD CONSTRAINT "persons_cost_center1_id_cost_centers_id_fk" FOREIGN KEY ("cost_center1_id") REFERENCES "public"."cost_centers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "persons" ADD CONSTRAINT "persons_cost_center2_id_cost_centers_id_fk" FOREIGN KEY ("cost_center2_id") REFERENCES "public"."cost_centers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "persons" ADD CONSTRAINT "persons_cost_center3_id_cost_centers_id_fk" FOREIGN KEY ("cost_center3_id") REFERENCES "public"."cost_centers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "persons" ADD CONSTRAINT "persons_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "persons" ADD CONSTRAINT "persons_job_type_id_job_types_id_fk" FOREIGN KEY ("job_type_id") REFERENCES "public"."job_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "persons" ADD CONSTRAINT "persons_class_id_personnel_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."personnel_classes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "persons" ADD CONSTRAINT "persons_work_type_id_work_types_id_fk" FOREIGN KEY ("work_type_id") REFERENCES "public"."work_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "persons" ADD CONSTRAINT "persons_contract_type_id_contract_types_id_fk" FOREIGN KEY ("contract_type_id") REFERENCES "public"."contract_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raises" ADD CONSTRAINT "raises_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "raises" ADD CONSTRAINT "raises_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_heads" ADD CONSTRAINT "result_heads_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_items" ADD CONSTRAINT "result_items_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_lines" ADD CONSTRAINT "result_lines_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_months" ADD CONSTRAINT "result_months_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_rules" ADD CONSTRAINT "result_rules_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "result_summary" ADD CONSTRAINT "result_summary_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scenarios" ADD CONSTRAINT "scenarios_period_id_budget_periods_id_fk" FOREIGN KEY ("period_id") REFERENCES "public"."budget_periods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sgk_rates" ADD CONSTRAINT "sgk_rates_work_type_id_work_types_id_fk" FOREIGN KEY ("work_type_id") REFERENCES "public"."work_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_scopes" ADD CONSTRAINT "user_scopes_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_scopes" ADD CONSTRAINT "user_scopes_cost_center_id_cost_centers_id_fk" FOREIGN KEY ("cost_center_id") REFERENCES "public"."cost_centers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_versions" ADD CONSTRAINT "user_versions_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "versions" ADD CONSTRAINT "versions_scenario_id_scenarios_id_fk" FOREIGN KEY ("scenario_id") REFERENCES "public"."scenarios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workdays" ADD CONSTRAINT "workdays_version_id_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "calc_runs_running_unique" ON "calc_runs" USING btree ("version_id") WHERE "calc_runs"."status" = 'running';--> statement-breakpoint
CREATE INDEX "entries_version_idx" ON "entries" USING btree ("version_id","kind");--> statement-breakpoint
CREATE INDEX "entries_person_idx" ON "entries" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "result_heads_idx" ON "result_heads" USING btree ("version_id","month");--> statement-breakpoint
CREATE INDEX "result_lines_person_idx" ON "result_lines" USING btree ("version_id","person_id","month");--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_action_check" CHECK ("audit_log"."action" in ('create', 'update', 'delete', 'download'));
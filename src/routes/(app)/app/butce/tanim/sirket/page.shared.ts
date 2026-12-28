import * as v from 'valibot';
import * as input from '#lib/app/schemas/inputs/index.js';
import { errorKeys } from '#lib/app/schemas/inputs/meta.js';
import { defineTable } from '#lib/components/ui/datatable/utils/table.js'; // saf (bileşen değil): sunucuda da kullanılır

export const oneParamsSchema = v.object({
	id: v.pipe(v.string(), v.uuid()),
	timestamp: v.optional(v.fallback(v.number(), 0), 0)
});

export const createFormSchema = v.object({
	// Teknik kod: Türkçe harf yok (İ/ı büyük-küçük dönüşümü kodu bozar)
	code: v.pipe(input.Text('code', { max: 20 }).code, v.regex(/^[A-Za-z0-9._-]*$/, 'glc_err_code')),
	name: v.pipe(input.Text('name').name, v.trim(), v.nonEmpty(errorKeys.required)),
	...input.Bool('manufacturing'),
	...input.Bool('treasuryIncentive'),
	...input.Bool('active')
});

export const updateFormSchema = v.object({
	id: v.pipe(input.Hidden('id').id, v.uuid()),
	...createFormSchema.entries
});

export const TABLE = defineTable({
	defaultSort: 'name',
	columns: {
		code: { label: 'glc_company_code', sortable: true, filter: true },
		name: { label: 'glc_company_name', sortable: true, filter: true },
		manufacturing: { label: 'glc_company_manufacturing', type: 'bool', sortable: true, filter: true },
		treasuryIncentive: { label: 'glc_company_treasury_incentive', type: 'bool', sortable: true, filter: true },
		active: { label: 'glc_active', type: 'bool', sortable: true, filter: true },
		createdAt: { label: 'glc_created_at', type: 'datetime', sortable: true }
	}
});

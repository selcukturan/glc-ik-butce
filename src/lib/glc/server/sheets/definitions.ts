import { inArray } from 'drizzle-orm';
import { CODES_SCREEN, DEFINITION_SCREENS, KIND_OPTIONS, LEGAL_AMOUNTS, LEGAL_RATES, LEGAL_SCREEN, OVERTIME_TYPES } from '../../sheets/definitions.js';
import { fold, type RowError } from '../../sheets/types.js';
import { currentUserId } from '../audit.js';
import {
	accountCodes,
	accountMappings,
	budgetCodes,
	companies,
	contractTypes,
	costCenters,
	incentives,
	jobs,
	jobTypes,
	legalEstimates,
	legalValues,
	organizations,
	paymentTypes,
	personIncentives,
	personnelClasses,
	sgkRates,
	taxBrackets,
	workTypes
} from '../db/schema.js';
import { screenStore, type Store } from './store.js';

const shared = (table: Store['table'], o: Partial<Store> = {}): Omit<Store, 'def'> => ({ table, versioned: false, ...o });

// ------------------------------------------------------------------ Tanımlar

/** Adından bilinen türlerin özel hesabı (sınır, ekran); kurumun eklediği türler "Diğer"dir */
const KIND_BY_NAME: [string, string][] = [...KIND_OPTIONS.map((o): [string, string] => [o.label, o.value]), ['Bireysel emeklilik işveren payı', 'pension']];
const kindOf = (name: string) => KIND_BY_NAME.find(([label]) => fold(label) === fold(name))?.[1] ?? 'other';

const T = DEFINITION_SCREENS;
export const COMPANY_STORE = screenStore(T.sirket, {
	companies: shared(companies, {
		prepare(values, { existing }) {
			if (!existing) values.createdBy = currentUserId();
		}
	})
});
export const ORGANIZATION_STORE = screenStore(T.organizasyon, { organizations: shared(organizations) });
export const COST_CENTER_STORE = screenStore(T.maliyet_merkezi, { costCenters: shared(costCenters) });
export const JOB_TYPE_STORE = screenStore(T.gorev_tipi, { jobTypes: shared(jobTypes) });
export const JOB_STORE = screenStore(T.gorev, { jobs: shared(jobs) });
export const CLASS_STORE = screenStore(T.personel_sinifi, { classes: shared(personnelClasses) });
export const WORK_TYPE_STORE = screenStore(T.calisma_sekli, { workTypes: shared(workTypes) });
export const CONTRACT_TYPE_STORE = screenStore(T.sozlesme_turu, { contractTypes: shared(contractTypes) });
export const PAYMENT_TYPE_STORE = screenStore(T.odeme_turu, {
	paymentTypes: shared(paymentTypes, {
		prepare(values, { existing }): RowError[] {
			values.kind ??= existing?.kind ?? kindOf(values.name);
			if (values.kind === 'wage' && values.group !== 'recurring') return [{ column: 'group', message: 'Temel ücret yinelenen ödemedir.' }];
			if ((values.kind === 'overtime' || values.kind === 'bonus') && values.group !== 'extra') return [{ column: 'group', message: 'Fazla mesai ve prim ek ödemedir.' }];
			return [];
		}
	})
});

// ------------------------------------------------------------------ Kodlar

export const CODES_STORE = screenStore(CODES_SCREEN, {
	accountCodes: shared(accountCodes),
	budgetCodes: shared(budgetCodes),
	mappings: shared(accountMappings)
});

// ------------------------------------------------------------------ Yasal tutarlar

const checkValidity = (values: Record<string, unknown>): RowError[] =>
	values.validTo && String(values.validTo) < String(values.validFrom) ? [{ column: 'validTo', message: 'Bitiş, başlangıçtan önce olamaz.' }] : [];

/** Teşvikte hesap yöntemi türden bellidir. `scale`: ekrandaki sayı (milyonda bir) → kayıttaki değer */
const METHOD: Record<string, { method: string; base: string; scale: number }> = {
	treasury: { method: 'Puan', base: 'SGK matrahı', scale: 100 },
	treasury_mfg: { method: 'Puan', base: 'SGK matrahı', scale: 100 },
	min_wage: { method: 'Günlük tutar', base: 'Prim günü', scale: 10_000 },
	disabled: { method: 'Oran', base: 'Asgari ücret üzerinden işveren SGK payı', scale: 1 },
	rd_sgk: { method: 'Oran', base: 'Hazine teşvikinden sonra kalan işveren SGK payı', scale: 1 },
	rd_stamp: { method: 'Oran', base: 'İstisnadan sonra kalan damga vergisi', scale: 1 },
	rd_tax: { method: 'Oran', base: 'İstisnadan sonra kalan gelir vergisi', scale: 1 },
	employment: { method: 'Oran', base: 'Kalan işveren SGK payı', scale: 1 }
};

const legal = (keys: { value: string }[], o: Partial<Store> = {}) =>
	shared(legalValues, {
		where: inArray(
			legalValues.key,
			keys.map((k) => k.value)
		),
		prepare: checkValidity,
		...o
	});

export const LEGAL_STORE = screenStore(LEGAL_SCREEN, {
	amounts: legal(LEGAL_AMOUNTS, {
		decorate(cells, record) {
			cells.unit = LEGAL_AMOUNTS.find((a) => a.value === record.key)?.unit ?? null;
		}
	}),
	rates: legal(LEGAL_RATES),
	overtime: legal(OVERTIME_TYPES),
	sgk: shared(sgkRates, { prepare: checkValidity }),
	brackets: shared(taxBrackets, { prepare: checkValidity }),
	incentives: shared(incentives, {
		prepare(values) {
			const { scale, method } = METHOD[values.kind];
			if (values.value !== null) values.value = Math.round(values.value / scale);
			if (values.open && !values.value) return [{ column: 'value', message: 'Açık teşvikin değeri girilmeli.' }];
			if (method === 'Oran' && values.value > 1_000_000) return [{ column: 'value', message: 'Oran 1’i (%100) aşamaz.' }];
			return checkValidity(values);
		},
		decorate(cells, record) {
			const m = METHOD[record.kind];
			cells.method = m.method;
			cells.base = m.base;
			cells.value = record.value === null ? null : (record.value * m.scale) / 1_000_000;
		}
	}),
	personIncentives: {
		table: personIncentives,
		versioned: true,
		scoped: 'person',
		prepare(values): RowError[] {
			if (!String(values.kind).startsWith('rd_')) return [];
			return values.rdTime ? [] : [{ column: 'rdTime', message: 'Ar-Ge teşvikinde süre oranı zorunludur.' }];
		}
	},
	estimates: { table: legalEstimates, versioned: true }
});

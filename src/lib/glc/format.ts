import { isHttpError } from '@sveltejs/kit';
import { getSelectedLang, t } from '#lib/app/localization/index.js';
import { fixedDigitsOptions, numberFormat } from '#lib/components/ui/datatable/utils/format.js';
import { g } from './i18n/index.js';
import type { Cell, Column } from './sheets/types.js';

/** TL tutar: 1.234,50 */
export const money = (n: number) => numberFormat(getSelectedLang(), fixedDigitsOptions(2)).format(n);
/** Kuruş → TL. Tabloya tutar TL verilir: seçilen hücrelerin toplamını tablo kendisi hesaplar. */
export const lira = (n: number) => n / 100;
/** Kuruş tutar */
export const kurus = (n: number) => money(lira(n));
const PLAIN: Intl.NumberFormatOptions = { maximumFractionDigits: 6 };
export const plain = (n: number) => numberFormat(getSelectedLang(), PLAIN).format(n);
export const percent = (rate: number) => (getSelectedLang() === 'tr' ? `%${plain(toPercent(rate))}` : `${plain(toPercent(rate))}%`);
/** 0,3 → 30; ikili kesir artığı temizlenir */
export const toPercent = (rate: number) => Math.round(rate * 1e8) / 1e6;
export const fromPercent = (n: number) => Math.round(n * 1e4) / 1e6;

export const isNumeric = (c: Column) => ['money', 'rate', 'factor', 'hours', 'int'].includes(c.type);

export function cellText(c: Column, value: Cell | undefined): string {
	if (value === null || value === undefined || value === '') return '';
	if (typeof value === 'number') {
		if (c.type === 'money') return money(value);
		if (c.type === 'rate') return percent(value);
		return c.key === 'year' || c.key === 'annualYear' ? String(value) : plain(value);
	}
	if (typeof value === 'boolean') return c.options ? g(c.options[value ? 0 : 1].label) : g(value ? 'Evet' : 'Hayır');
	return c.type === 'choice' || c.type === 'info' ? g(value) : value;
}

/** Bütçe uçlarının hatası: ileti Türkçe metindir, değerleri errorId'dedir (server/context.ts, throwUserError) */
export function errorText(err: unknown): string {
	if (!isHttpError(err)) return t('error_generic');
	const { message, errorId } = err.body as { message: string; errorId?: string };
	if (errorId?.startsWith('{')) return g(message, JSON.parse(errorId));
	const own = g(message);
	return own === message ? t(message, undefined, message) : own;
}

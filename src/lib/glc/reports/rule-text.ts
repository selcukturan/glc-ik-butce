import { decodeRule } from '../engine/rule.js';
import { percent } from '../format.js';
import { g } from '../i18n/index.js';
import { monthLabel } from '../sheets/types.js';

const SOURCES: Record<string, string> = {
	recurring: 'Yinelenen ödeme girişi',
	payroll: 'Bordro icmali',
	extra: 'Ek ödeme girişi',
	unassigned: 'Kişisi belli olmayan ödeme',
	overtime: 'Fazla mesai: brüt ücret ÷ aylık saat × saat × katsayı',
	share: 'İşveren payı: SGK matrahı × oran',
	incentive: 'Teşvik: işveren maliyetinden düşülür',
	inflation: 'Önceki yılın aynı ayı × enflasyon',
	filled: 'Eksik ay, ilk tam ayın ödemesiyle dolduruldu'
};
const METHODS: Record<string, string> = { person: 'kişi bazında', distribute: 'dağıtım', unit: 'birim maliyet' };

/** Sonuç satırını belirleyen kuralın okunur hali */
export function ruleText(rule: string): string {
	const r = decodeRule(rule);
	const parts = [g(SOURCES[r.source])];
	if (r.method) parts.push(g(METHODS[r.method]));
	if (r.net !== undefined) parts.push(g(r.net ? 'netten brüte' : 'brüt'));
	for (const [month, rate] of r.raises) parts.push(g('{month} zammı {rate}', { month: monthLabel(month), rate: percent(rate / 1_000_000) }));
	return parts.join(', ');
}
export const RULE_TEXTS = [...Object.values(SOURCES), ...Object.values(METHODS)];

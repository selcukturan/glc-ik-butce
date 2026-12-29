import type { YM } from './month.js';
import type { EngineEntry, EntryKind, Method } from './types.js';

/**
 * Sonuç satırını belirleyen kural, kısa metin olarak: 'kaynak|şekil|brüt-net|ay:oran,ay:oran'.
 * Farklı kural sayısı azdır; veritabanında ayrı tabloda bir kez tutulur, ekranda kullanıcının diline çevrilir.
 */
export interface Rule {
	source: EntryKind | 'payroll' | 'share' | 'incentive' | 'inflation' | 'filled';
	method?: Method;
	net?: boolean;
	raises: [YM, number][];
}

export const encodeRule = (r: Rule) =>
	[r.source, r.method ?? '', r.net === undefined ? '' : r.net ? 'net' : 'gross', r.raises.map((x) => x.join(':')).join(',')].join('|');

export function decodeRule(s: string): Rule {
	const [source, method, net, raises] = s.split('|');
	return {
		source: source as Rule['source'],
		method: (method || undefined) as Method | undefined,
		net: net ? net === 'net' : undefined,
		raises: raises ? raises.split(',').map((x) => x.split(':').map(Number) as [YM, number]) : []
	};
}

export const entryRule = (e: EngineEntry, raises: [YM, number][]) => encodeRule({ source: e.fromPayroll ? 'payroll' : e.kind, method: e.method, net: e.net, raises });

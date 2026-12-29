import type { IconKey } from '#lib/components/icons/index.js';
import type { BaseTranslationKeys } from '#lib/app/localization/translations/index.js';

// Uygulamanın öne çıkan bölümleri: karşılama panosu (/app, kaynak anahtarıyla izne göre süzülür ve bağlanır) ve
// tanıtım sayfası (/) aynı listeyi kullanır.
export type Feature = {
	key: string; // acl_resources anahtarı (kartın gideceği sayfa)
	icon: IconKey;
	title: BaseTranslationKeys;
	desc: BaseTranslationKeys;
	tone: string; // ikon zemini ve rengi
};

// Tailwind sınıfları tam yazılmalı (dinamik birleştirme derlemede görünmez). Koyu temada tonlar kendiliğinden döner.
export const features: Feature[] = [
	{ key: 'butce.veri.personel', icon: 'users', title: 'dash_f_glc_people_title', desc: 'dash_f_glc_people_desc', tone: 'bg-accent-soft text-accent-text' },
	{ key: 'butce.veri.icmal', icon: 'file', title: 'dash_f_glc_payroll_title', desc: 'dash_f_glc_payroll_desc', tone: 'bg-info-soft text-info-text' },
	{ key: 'butce.hesap.hesaplama', icon: 'refresh', title: 'dash_f_glc_calc_title', desc: 'dash_f_glc_calc_desc', tone: 'bg-success-soft text-success-text' },
	{ key: 'butce.yonetim.onay', icon: 'check_check', title: 'dash_f_glc_approval_title', desc: 'dash_f_glc_approval_desc', tone: 'bg-warning-soft text-warning-text' },
	{ key: 'butce.rapor.rapor', icon: 'chart_spline', title: 'dash_f_glc_report_title', desc: 'dash_f_glc_report_desc', tone: 'bg-danger-soft text-danger-text' },
	{ key: 'settings.acl.permissions', icon: 'users', title: 'dash_f_acl_title', desc: 'dash_f_acl_desc', tone: 'bg-muted text-fg-muted' }
];

export const GITHUB_URL = 'https://github.com/selcukturan/glc-ik-butce';

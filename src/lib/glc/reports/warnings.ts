/** Hesabın uyarıları: kod → ekrandaki metin. Uyarı hesabı durdurmaz. */
export const WARNINGS: Record<string, string> = {
	no_wage: 'Temel ücreti olmayan kişiler hesaba girmedi',
	below_min_wage: 'Ücreti asgari ücretin altında kalan kişiler',
	no_match: 'Kapsamına o ay kimse uymayan girişler, tutar yazılmadı',
	no_workdays: 'İş günü girilmemiş aylar, yemek hesaplanmadı',
	no_rates: 'Çalışma şeklinin SGK oranı yok, tam zamanlı oranı kullanıldı',
	no_tax_base: 'Biriken vergi matrahı tahmin edilen kişiler',
	yearly_overtime: 'Yıllık fazla mesai sınırını aşan kişiler',
	incentive_ended: 'Teşvik hakkı biten kişiler, sonraki aylarda düşülmedi',
	joiner_filled: 'Yıl içinde başlayan ya da dönen kişiler, sonraki yıllar 12 aya tamamlandı',
	legal_estimated: 'Resmi tutarı olmadığı için tahmini artışla hesaplanan yasal tutarlar',
	legal_no_estimate: 'Resmi tutarı ve tahmini artışı olmayan yasal tutarlar, önceki yılın tutarı kullanıldı'
};

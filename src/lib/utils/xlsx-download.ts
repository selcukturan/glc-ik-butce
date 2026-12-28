const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * Excel dosyasını tarayıcıda indirir (writeXlsx'in çıktısı): Blob → geçici adres → <a download>. Adres hemen bırakılmaz: bazı
 * tarayıcılar indirmeyi tıklamadan sonra başlatır.
 */
export function downloadXlsx(bytes: Uint8Array<ArrayBuffer>, fileName: string) {
	const url = URL.createObjectURL(new Blob([bytes], { type: XLSX_MIME }));
	const a = document.createElement('a');
	a.href = url;
	a.download = fileName;
	a.hidden = true;
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

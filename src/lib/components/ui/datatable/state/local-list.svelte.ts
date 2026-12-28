import { getSelectedLang } from '#lib/app/localization/index.js';
import { sortRows } from '../utils/sort.js';
import type { ListSource, TableQuery } from './list-state.svelte.js';

/**
 * Tarayıcıdaki satırları DataTable'a veren liste: sunucu sorgusu yok, sıralama tarayıcıda, sayfalama yok (sanal kaydırma uzun
 * listeyi taşır). Satırların sahibi sayfadır: ekleme, silme ve düzenleme doğrudan sayfanın $state dizisinde yapılır.
 *
 * @example
 * let rows = $state<Item[]>([]);
 * const list = dt.createLocalList(() => rows, { sort: '-price' }); // süzme: () => rows.filter(…)
 * <dt.DataTable {list} {columns} onCellEdit={({ row, field, value }) => void Object.assign(row, { [field]: value })} />
 */

export type LocalListOptions = {
	sort?: string; // başlangıç sıralaması: '-price,name' (varsayılan: satırların kendi sırası)
};

export class LocalList<T extends { id: string | number }> implements ListSource<T[]> {
	readonly #rows: () => readonly T[];
	sort = $state('');

	readonly #sorted = $derived.by(() => sortRows(this.#rows(), this.sort, getSelectedLang()));

	// Sorgu nesnesi yalnızca sıralama değişince yenilenir, satırlar current'tan okunur: tablo yeni nesneyi yeni sorgu sayar (en üste
	// kayar, düzenleyiciyi kapatır). Satır eklenince, silinince ya da düzenlenince konum ve aktif kayıt korunur.
	readonly query: TableQuery<T[]> = $derived.by(() => {
		void this.sort;
		const rows = () => this.#sorted;
		return {
			get current() {
				return rows();
			},
			ready: true,
			loading: false,
			error: undefined
		};
	});

	constructor(rows: () => readonly T[], { sort = '' }: LocalListOptions = {}) {
		this.#rows = rows;
		this.sort = sort;
	}

	readonly setSort = (sort: string) => {
		this.sort = sort;
	};

	readonly paginate = () => {}; // sayfalama yok; ListSource için
}

/** Tarayıcıdaki satırlardan liste. rows fonksiyondur: içinde okunan $state değişince tablo güncellenir. */
export const createLocalList = <T extends { id: string | number }>(rows: () => readonly T[], options?: LocalListOptions) => new LocalList<T>(rows, options);

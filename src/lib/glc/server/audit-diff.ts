type Fields = Record<string, unknown>;

/** İki kayıt arasında değişen alanların eski ve yeni değerleri; fark yoksa undefined. (Saf: veritabanı gerekmez.) */
export function changedFields(before: Fields, after: Fields): { before: Fields; after: Fields } | undefined {
	const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
	if (keys.length === 0) return undefined;
	const pick = (row: Fields) => Object.fromEntries(keys.map((key) => [key, row[key]]));
	return { before: pick(before), after: pick(after) };
}

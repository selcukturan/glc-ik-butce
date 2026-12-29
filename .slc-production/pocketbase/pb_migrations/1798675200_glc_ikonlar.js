/// <reference path="../pb_data/types.d.ts" />
/** Bütçe menüsünün tablo ikonu, altyapının data_table modülünün anahtarıyla aynı addaydı; Kaynaklar ekranında ikisi karışıyordu. */
const change = (from, to) => (app) => {
	for (const resource of app.findAllRecords('acl_resources')) {
		if (!resource.get('key').startsWith('butce.') || resource.get('icon') !== from) continue;
		resource.set('icon', to);
		app.save(resource);
	}
};

migrate(change('data_table', 'file_symlink'), change('file_symlink', 'data_table'));

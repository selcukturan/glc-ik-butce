/// <reference path="../pb_data/types.d.ts" />
/**
 * Menü: Veri Tablosu → Demolar → Yerel Veri (dt.createLocalList). Herkes erişir (diğer demolar gibi).
 * Üst grup ya da erişim işlemi silinmişse ya da kaynak zaten varsa bir şey yapılmaz.
 */
const KEY = 'data_table.demos.local';
const LABEL = 'Yerel Veri';

const find = (app, collection, key) => {
	try {
		return app.findFirstRecordByData(collection, 'key', key);
	} catch {
		return null;
	}
};

migrate(
	(app) => {
		const parent = find(app, 'acl_resources', 'data_table.demos');
		const access = find(app, 'acl_actions', 'access');
		if (!parent || !access || find(app, 'acl_resources', KEY)) return;

		const resource = new Record(app.findCollectionByNameOrId('acl_resources'), {
			key: KEY,
			label: LABEL,
			search_label: LABEL.toLowerCase(),
			kind: 'page',
			icon: 'file_symlink',
			href: '/app/data-table/demos/local',
			match: 'exact',
			sort: 105,
			active: true,
			hidden: false,
			parent: parent.id,
			actions: [access.id]
		});
		app.save(resource);

		const label = `Herkes · ${LABEL} · ${access.get('label')}`;
		app.save(
			new Record(app.findCollectionByNameOrId('acl_permissions'), {
				resource: resource.id,
				action: access.id,
				role: '',
				user: '',
				effect: 'allow',
				label,
				search_label: label
					.normalize('NFD')
					.replace(/[\u0300-\u036f]/g, '')
					.toLowerCase()
					.replace(/ı/g, 'i')
			})
		);
	},
	(app) => {
		const resource = find(app, 'acl_resources', KEY);
		if (resource) app.delete(resource); // izni de silinir (cascade)
	}
);

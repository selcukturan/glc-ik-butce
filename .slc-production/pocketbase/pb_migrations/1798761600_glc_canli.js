/// <reference path="../pb_data/types.d.ts" />
/**
 * Canlı kurulumun başlangıç ayarı. Yalnızca GLC_REMOVE_DEMO=1 iken çalışır (.env.production); geliştirmede hiçbir şey yapmaz.
 * - Parolaları herkese açık iki hazır hesap kalkar. İlk süper kullanıcı sunucuda komutla açılır (docs/glc/kurulum.md).
 * - Altyapının tanıtım menüleri kapanır; Ayarlar yalnızca yönetici rollerine açık kalır.
 * - Varsayılan dil Türkçe olur; kullanıcı kendi dilini yine seçebilir.
 */
const DEMO_MODULES = ['data_table', 'logs', 'developments'];

migrate(
	(app) => {
		if ($os.getenv('GLC_REMOVE_DEMO') !== '1') return;

		// Hesap elle silinmişse liste boş gelir, geçiş durmaz
		const byEmail = (collection, email) => app.findAllRecords(collection, $dbx.hashExp({ email }));
		for (const user of byEmail('sys_users', 'demo@slc.tr')) app.delete(user);
		// PocketBase son süper kullanıcının silinmesine izin vermez: kimsenin bilmediği bir parola verilir
		for (const superuser of byEmail('_superusers', 'demoadmin@slc.tr')) {
			superuser.set('email', 'kapali@example.com');
			superuser.setPassword($security.randomString(50));
			app.save(superuser);
		}

		const resources = app.findAllRecords('acl_resources');
		const inModule = (key, module) => key === module || key.startsWith(`${module}.`);
		for (const resource of resources) {
			if (!DEMO_MODULES.some((module) => inModule(resource.get('key'), module))) continue;
			resource.set('active', false);
			app.save(resource);
		}

		const admins = app.findAllRecords('acl_roles').filter((role) => ['admin', 'superadmin'].includes(role.get('type')));
		const settings = resources.filter((resource) => inModule(resource.get('key'), 'settings')).map((resource) => resource.id);
		for (const permission of app.findAllRecords('acl_permissions')) {
			if (permission.get('role') || permission.get('user') || !settings.includes(permission.get('resource'))) continue;
			for (const role of admins) {
				const copy = new Record(app.findCollectionByNameOrId('acl_permissions'), {
					resource: permission.get('resource'),
					action: permission.get('action'),
					role: role.id,
					user: '',
					effect: 'allow',
					label: permission.get('label').replace('Herkes', role.get('label')),
					search_label: permission.get('search_label').replace('herkes', role.get('search_label'))
				});
				app.save(copy);
			}
			app.delete(permission);
		}

		const app_settings = app.findRecordById('sys_settings', 'appsettings0001');
		app_settings.set('default_language', 'tr');
		app.save(app_settings);
	},
	() => {
		// Silinen hesap geri getirilmez
	}
);

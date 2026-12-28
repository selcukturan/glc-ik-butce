/// <reference path="../pb_data/types.d.ts" />
/**
 * Bütçe ekranlarının yetki kaynakları (menü ve izinler). Yeni ekran yeni bir geçiş dosyasıyla eklenir.
 * Altyapının başlangıç kaynaklarından farklı olarak "Herkes" hiçbir işleme izinli değildir: parolası herkese açık demo
 * kullanıcı da dahil, yetki verilmeyen kimse bütçe verisini göremez. Yönetici rolleri izinlidir; diğer rollere yetki
 * Ayarlar → Yetkiler ekranından verilir.
 */
const normalize = (value) =>
	String(value ?? '')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/ı/g, 'i');

// [key, parentKey, kind, label, icon, href, sort, actions] — üst kayıt önce gelir
const RESOURCES = [
	['butce', null, 'module', 'Bütçe', 'database', '', 15, []],
	['butce.tanim', 'butce', 'group', 'Tanımlar', '', '', 10, []],
	['butce.tanim.sirket', 'butce.tanim', 'page', 'Şirketler', 'file_symlink', '/app/butce/tanim/sirket', 10, ['access', 'list', 'view', 'create', 'update']]
];
const ADMIN_ROLES = ['admin', 'superadmin'];

migrate(
	(app) => {
		const resourcesCol = app.findCollectionByNameOrId('acl_resources');
		const permissionsCol = app.findCollectionByNameOrId('acl_permissions');
		const adminRoles = app.findAllRecords('acl_roles').filter((role) => ADMIN_ROLES.includes(role.get('type')));
		const actionOf = (key) => app.findFirstRecordByData('acl_actions', 'key', key);

		const resourceIds = {};
		for (const [key, parentKey, kind, label, icon, href, sort, actionKeys] of RESOURCES) {
			const actions = actionKeys.map(actionOf);
			const resource = new Record(resourcesCol, {
				key,
				label,
				search_label: normalize(label),
				kind,
				icon,
				href,
				match: href ? 'exact' : '',
				sort,
				active: true,
				hidden: false,
				parent: parentKey ? resourceIds[parentKey] : '',
				actions: actions.map((action) => action.id)
			});
			app.save(resource);
			resourceIds[key] = resource.id;

			for (const role of adminRoles) {
				for (const action of actions) {
					const permissionLabel = `${role.get('label')} · ${label} · ${action.get('label')}`;
					app.save(
						new Record(permissionsCol, {
							resource: resource.id,
							action: action.id,
							role: role.id,
							user: '',
							effect: 'allow',
							label: permissionLabel,
							search_label: normalize(permissionLabel)
						})
					);
				}
			}
		}
	},
	(app) => {
		// Kaynak silinince izinleri de silinir (cascade). Çocuklar önce: üst kayıt silinemez.
		for (const [key] of [...RESOURCES].reverse()) {
			try {
				app.delete(app.findFirstRecordByData('acl_resources', 'key', key));
			} catch {
				// zaten silinmiş
			}
		}
	}
);

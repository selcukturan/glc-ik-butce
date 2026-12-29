/// <reference path="../pb_data/types.d.ts" />
/**
 * Bütçenin bütün ekranları ve üç bütçe rolü. "Herkes" hiçbir işleme izinli değildir.
 * Yönetici rolleri yalnızca ücret içermeyen ekranları görür (tanımlar, kodlar, yasal tutarlar, veri kapsamı).
 * Yetki ekranı açar; kişinin hangi şirketin verisini göreceğini ayrıca "Veri kapsamı" ekranı belirler (PostgreSQL).
 */
const normalize = (value) =>
	String(value ?? '')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/ı/g, 'i');

const FULL = ['access', 'list', 'view', 'create', 'update', 'delete', 'export'];
const A = 'admin';
const H = 'Bütçe hazırlayan';
const Y = 'Yayın onaylayan';
const R = 'Rapor kullanıcısı';
const READ = ['access', 'list', 'view', 'export'];

// [key, parentKey, kind, label, icon, href, sort, actions, { rol: işlemler }] — üst kayıt önce gelir
const page = (key, parent, label, icon, sort, actions, grants) => [
	`butce.${parent}.${key}`,
	`butce.${parent}`,
	'page',
	label,
	icon,
	`/app/butce/${parent}/${key}`.replace(/_/g, '-'),
	sort,
	actions,
	grants
];
const group = (key, label, sort) => [`butce.${key}`, 'butce', 'group', label, '', '', sort, [], {}];
const all = { [H]: FULL };
const shared = { [A]: FULL, [H]: FULL };

const RESOURCES = [
	group('yonetim', 'Yönetim', 10),
	page('donem', 'yonetim', 'Bütçe dönemi', 'home', 10, ['access', 'list', 'create', 'update', 'delete'], {
		[H]: ['access', 'list', 'create', 'update', 'delete'],
		[Y]: ['access', 'list']
	}),
	page('kod', 'yonetim', 'Muhasebe ve bütçe kodları', 'data_table', 20, FULL, shared),
	page('onay', 'yonetim', 'Onay', 'check_check', 30, ['access', 'list', 'update'], { [H]: ['access', 'list'], [Y]: ['access', 'list', 'update'] }),
	page('kapsam', 'yonetim', 'Veri kapsamı', 'users', 40, ['access', 'list', 'update'], { [A]: ['access', 'list', 'update'] }),

	group('veri', 'Veri girişi', 20),
	page('personel', 'veri', 'Personel ve kadro', 'users', 10, FULL, all),
	page('icmal', 'veri', 'Bordro icmali', 'file', 20, ['access', 'list', 'create', 'delete', 'export'], { [H]: ['access', 'list', 'create', 'delete', 'export'] }),
	page('disi', 'veri', 'Bütçe dışı kişiler', 'user', 30, FULL, all),

	group('parametre', 'Parametre', 30),
	page('ucret_kurali', 'parametre', 'Ücret kuralları', 'chart_spline', 10, FULL, all),
	page('enflasyon', 'parametre', 'Enflasyon oranları', 'chart_spline', 20, FULL, all),
	page('yasal', 'parametre', 'Yasal tutarlar', 'info', 30, FULL, shared),

	group('hesap', 'Bütçe hesaplama', 40),
	page('yinelenen', 'hesap', 'Yinelenen ödemeler', 'refresh', 10, FULL, all),
	page('mesai', 'hesap', 'Fazla mesai', 'data_table', 20, FULL, all),
	page('prim', 'hesap', 'Prim', 'data_table', 30, FULL, all),
	page('yemek_sigorta', 'hesap', 'Yemek ve sigortalar', 'data_table', 40, FULL, all),
	page('ek', 'hesap', 'Ek ödemeler', 'plus', 50, FULL, all),
	page('hesaplama', 'hesap', 'Hesaplama', 'check', 60, ['access', 'list', 'create', 'update'], { [H]: ['access', 'list', 'create', 'update'] }),

	group('rapor', 'Raporlar', 50),
	// view: kişi bazlı rapor. Rapor kullanıcısında yoktur; kişi adı ve ücreti görmez.
	page('rapor', 'rapor', 'Raporlar ve aktarım', 'chart_spline', 10, READ, { [H]: READ, [Y]: ['access', 'list', 'export'], [R]: ['access', 'list', 'export'] }),

	page('organizasyon', 'tanim', 'Organizasyonlar', 'data_table', 20, FULL, shared),
	page('maliyet_merkezi', 'tanim', 'Maliyet merkezleri', 'data_table', 30, FULL, shared),
	page('gorev_tipi', 'tanim', 'Görev tipleri', 'data_table', 40, FULL, shared),
	page('gorev', 'tanim', 'Görevler', 'data_table', 50, FULL, shared),
	page('personel_sinifi', 'tanim', 'Personel sınıfları', 'data_table', 60, FULL, shared),
	page('calisma_sekli', 'tanim', 'Çalışma şekilleri', 'data_table', 70, FULL, shared),
	page('sozlesme_turu', 'tanim', 'Sözleşme türleri', 'data_table', 80, FULL, shared),
	page('odeme_turu', 'tanim', 'Ödeme türleri', 'data_table', 90, FULL, shared)
];
const ROLES = [H, Y, R];
const COMPANY = 'butce.tanim.sirket';

function grant(app, resource, resourceLabel, role, actionKeys) {
	const collection = app.findCollectionByNameOrId('acl_permissions');
	for (const key of actionKeys) {
		const action = app.findFirstRecordByData('acl_actions', 'key', key);
		const label = `${role.get('label')} · ${resourceLabel} · ${action.get('label')}`;
		const values = { resource: resource.id, action: action.id, role: role.id, user: '', effect: 'allow', label, search_label: normalize(label) };
		app.save(new Record(collection, values));
	}
}

migrate(
	(app) => {
		const roles = app.findCollectionByNameOrId('acl_roles');
		const holders = { [A]: app.findAllRecords('acl_roles').filter((role) => ['admin', 'superadmin'].includes(role.get('type'))) };
		for (const label of ROLES) {
			const role = new Record(roles, { type: 'user', label, search_label: normalize(label), level: 100, status: 'active' });
			app.save(role);
			holders[label] = [role];
		}

		const resourcesCol = app.findCollectionByNameOrId('acl_resources');
		const actionId = (key) => app.findFirstRecordByData('acl_actions', 'key', key).id;
		for (const [key, parentKey, kind, label, icon, href, sort, actions, grants] of RESOURCES) {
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
				parent: app.findFirstRecordByData('acl_resources', 'key', parentKey).id,
				actions: actions.map(actionId)
			});
			app.save(resource);
			for (const [name, granted] of Object.entries(grants)) for (const role of holders[name]) grant(app, resource, label, role, granted);
		}

		// Şirketler ekranına silme ve dışa aktarma eklendi; tanımlar menüde en sona alındı
		const company = app.findFirstRecordByData('acl_resources', 'key', COMPANY);
		company.set('actions', FULL.map(actionId));
		company.set('icon', 'data_table');
		app.save(company);
		for (const role of holders[A]) grant(app, company, company.get('label'), role, ['delete', 'export']);
		grant(app, company, company.get('label'), holders[H][0], FULL);
		const definitions = app.findFirstRecordByData('acl_resources', 'key', 'butce.tanim');
		definitions.set('sort', 60);
		app.save(definitions);
	},
	(app) => {
		for (const [key] of [...RESOURCES].reverse()) {
			try {
				app.delete(app.findFirstRecordByData('acl_resources', 'key', key));
			} catch {
				// zaten silinmiş
			}
		}
		for (const label of ROLES) {
			try {
				app.delete(app.findFirstRecordByData('acl_roles', 'label', label));
			} catch {
				// zaten silinmiş
			}
		}
	}
);

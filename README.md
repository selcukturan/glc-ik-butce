[🇹🇷 Türkçe](README.tr.md)

# GLC İK Bütçe

Open source web application for HR departments to prepare personnel budgets under Turkish payroll rules. It calculates payroll itself and does not connect to any external system. Domain: [ikbutce.net](https://ikbutce.net).

> [!NOTE]
> Pre-1.0 trial version. Compare the results with your own payroll and your accountant before relying on them.

## Structure

| Layer                              | Technology                               |
| ---------------------------------- | ---------------------------------------- |
| UI and server                      | SvelteKit (remote functions), Svelte 5   |
| Users, permissions, menu, settings | PocketBase                               |
| Budget data                        | PostgreSQL 18 (ICU Turkish), Drizzle ORM |

Budget code lives in `src/lib/glc/`, database migrations in `drizzle/`.

## Quick start

Requirements: Node.js 24+, Docker (Compose v2), Git.

```bash
git clone https://github.com/selcukturan/glc-ik-butce.git
cd glc-ik-butce
npm ci
npm run pb           # PocketBase (Docker): http://localhost:8299
npm run pg           # PostgreSQL (Docker): 127.0.0.1:5457
npm run db:migrate   # creates the PostgreSQL tables
npm run dev          # app: http://localhost:5756
```

Creating the first users and loading the sample budget: [setup](docs/glc/kurulum.md#ilk-kullanıcılar). Using the screens: [user guide](docs/glc/kullanim.md) (both in Turkish).

Ports and development settings are in `.env.development`. After a schema change: `npm run db:generate -- --name=change`, then `npm run db:migrate`.

> [!WARNING]
> The development setup creates two ready-made accounts whose **passwords are public** (a demo user and a PocketBase superuser); use them only on your own computer. They are disabled in the production setup: [going live](docs/glc/kurulum.md#canlıya-alma) (in Turkish). Never add real personnel data to the repository.

## Foundation and documentation

The application is built on [sveltekitpocketbase.slc.tr](https://github.com/selcukturan/sveltekitpocketbase.slc.tr). [docs/](docs/en/README.md) and [CHANGELOG.md](CHANGELOG.md) describe that foundation; ports and addresses there belong to it.

## License

[MIT](LICENSE)

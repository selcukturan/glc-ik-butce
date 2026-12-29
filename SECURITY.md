[🇹🇷 Türkçe](SECURITY.tr.md)

# Security Policy

## Supported versions

Security fixes go into the latest release only. The project is in `0.x`: update to the newest version before reporting.

| Version          | Supported |
| ---------------- | --------- |
| latest `0.1.x`   | ✅        |
| older / `-alpha` | ❌        |

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Report privately instead:

1. Go to the repository's **Security** tab → **Report a vulnerability** ([direct link](https://github.com/selcukturan/glc-ik-butce/security/advisories/new)).
2. Describe the problem, the affected file or page, and the steps to reproduce it.

You can expect an initial response within a week. Once a fix is released, the report is published as a security advisory, with credit if you want it.

## Scope

- **In scope:** the code in this repository: remote functions, permission checks (ACL), PocketBase rules and hooks, session handling, the Docker and deployment files.
- **Foundation:** report vulnerabilities that come from [sveltekitpocketbase.slc.tr](https://github.com/selcukturan/sveltekitpocketbase.slc.tr) to that repository.
- **Out of scope:** vulnerabilities in SvelteKit, PocketBase or other dependencies (report them to those projects), and weaknesses of your own server setup.

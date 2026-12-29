# Madar

B2B industrial and commercial real estate for Egypt: a public site, a staff workspace, one API, one database.

The architecture, decisions and business rules are in [docs/architecture](docs/architecture/00-README.md). Start there.

## Look at it

Needs Node.js 22.19 or newer. No Docker and no cloud account.

```sh
corepack enable
pnpm install
cp apps/api/.dev.vars.example apps/api/.dev.vars   # once; see below
pnpm preview
```

| Page             | Address                                  |
| ---------------- | ---------------------------------------- |
| Public site      | http://localhost:4300                    |
| Staff workspace  | http://staff.localhost:4300              |
| Design system    | http://staff.localhost:4300/design       |
| Staff page, demo | http://staff.localhost:4300/design/staff |
| Home page design | http://staff.localhost:4300/design/home  |

`pnpm preview` prints the staff phone numbers and every login code, because nothing is really sent. The second step asks for an authenticator app: add the key that the page shows by hand. Data lives in memory and disappears when you stop it.

The preview does not run the background worker, which sends queued messages and finishes interrupted scans. `pnpm --filter @madar/api dev:worker` starts it, and needs a local Supabase.

For this preview, `.dev.vars` needs any text in `SUPABASE_PUBLISHABLE_KEY`, the exact text `local-secret` in `SUPABASE_SECRET_KEY`, and at least 32 random characters in `OTP_HMAC_KEY`.

> The preview runs our real migrations and functions in an embedded PostgreSQL, but **imitates** Supabase Auth. It proves our code, not Supabase's behaviour.

## Against a real Supabase

Needs Docker and about 4 GB of free memory, half of it for the malware scanner. Run it after any change to migrations, login, files, or the versions of Supabase and ClamAV. CI runs it on every pull request.

```sh
pnpm dlx --allow-build=supabase supabase start -x studio,imgproxy,realtime,logflare,vector,edge-runtime,postgres-meta,supavisor,mailpit
pnpm dlx --allow-build=supabase supabase db reset
docker build --tag madar-clamav infra/clamav
docker run --detach --name madar-clamav --publish 127.0.0.1:3310:3310 madar-clamav   # ready after about a minute
# Put the two keys that `start` prints into the environment, then:
pnpm --filter @madar/api test:supabase
pnpm dlx --allow-build=supabase supabase stop
docker rm --force madar-clamav
```

## Layout

| Folder               | Contents                                                       |
| -------------------- | -------------------------------------------------------------- |
| `apps/web`           | Public and staff sites (Next.js App Router, built with vinext) |
| `apps/api`           | The API (Hono on Cloudflare Workers)                           |
| `packages/contracts` | Schemas, permissions and error codes shared by all             |
| `packages/ui`        | Design tokens and components                                   |
| `packages/messaging` | Message texts and channels                                     |
| `supabase`           | Migrations, local settings, database tests                     |
| `infra`              | The image of the malware scanner                               |

## Checks

| Command                                            | What it does                                                                                                                                |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint`, `pnpm typecheck`, `pnpm format:check` | Static checks. Lint also blocks direction-specific classes, raw colours, unloaded font weights, and Arabic text outside the word catalogues |
| `pnpm test`                                        | Database, API and package tests                                                                                                             |
| `pnpm build && pnpm check:bundle`                  | Production build; fails if a server setting reaches the browser                                                                             |
| `pnpm --filter @madar/web e2e`                     | Browser tests, starting the preview by itself after a build                                                                                 |
| `pnpm --filter @madar/web build:next`              | Proves the site still builds without vinext (ADR-002)                                                                                       |

## First executive

An empty system has no staff, so nobody can add any. `api.bootstrap_first_executive(phone, name)` creates one, only with the server's secret key, and refuses for ever after the first staff member exists. Running it on a real environment needs the owner's approval.

Add a second executive right after that. Nobody can change their own account, so only another executive can restore a lost authenticator.

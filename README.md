# KrakStack Template

A full-stack starter built with **Effect UI HTML** and **Effect HTTP**. It includes server-rendered public pages, English and French documentation, and an authenticated, organization-scoped task workspace with optimistic updates.

## Quick start

Start Docker for PostgreSQL and use [Bun](https://bun.sh/) 1.5.0. The template requires an existing, onboarded KrakStack Auth server. Sign in as an administrator when prompted. No `.env` file is required.

For Auth running in development mode on the same host at [localhost:3001](http://localhost:3001):

```bash
bun install --frozen-lockfile
bun run dev
```

Open [http://localhost:3000](http://localhost:3000). [Alchemy](alchemy.run.ts) starts Vite and publishes PostgreSQL 18 on `127.0.0.1:15432`. Keep `.alchemy/` private. Use `PORT=3100` or `POSTGRES_PORT=15433` to change ports. Alchemy registers the app domain with Auth automatically.

**Docker or remote Auth:** The required webhook must be reachable from Auth. Forward a public HTTPS origin you control to Vite and use it for each deployment. For example:

```bash
VITE_SITE_URL=https://app.example.com bun run dev
```

Run `bun run test` with Docker running. [Vitest setup](tests/database.ts) creates a unique Alchemy stage per run, starts PostgreSQL on a free loopback port, migrates it once and removes it after the run. Tests run independently of the development stack and Auth server.

### External Auth

To use another server, set `KRAKSTACK_AUTH_ADMIN_URL` to its HTTPS or local loopback origin for each Alchemy command. Use a separate stage for each Auth instance. For example, to run alongside an existing stack:

```bash
ALCHEMY_STAGE=preview POSTGRES_PORT=15433 PORT=3100 KRAKSTACK_AUTH_ADMIN_URL=http://localhost:3101 bun run dev
```

`KrakstackAuth.providers({ url })` uses the normal admin APIs and keeps the login session in memory. The stack manages the app’s project, domain, and scoped service key. Until the Auth SDK release includes the Alchemy exports, Bun applies the SDK patch in `patches/` during install.

`KrakstackAuth.App` registers `/api/webhooks/auth` on the app origin and passes Auth’s signing secret to the server for account and organization cleanup.

`bun alchemy destroy --stage local` deletes the application project, domain, webhook, service key and development database. The external Auth server and accounts remain. For a custom stage, specify its name and the same Auth URL, for example `KRAKSTACK_AUTH_ADMIN_URL=http://localhost:3101 bun alchemy destroy --stage preview`.

### Using your own services

To start Vite directly with `bun --bun vite dev`, use [`.env.example`](.env.example) as a reference:

- Set `DATABASE_URL` to your PostgreSQL database. Effect's Postgres migrator applies [the migrations](src/db/migrations) when the API initializes; there is no separate schema push step.
- Set `VITE_SITE_URL` to the app URL and `VITE_KRAKSTACK_AUTH_PROJECT_ID` to the Auth project ID.
- Configure `KRAKSTACK_AUTH_URL`, the service API key, and `APP_SECRET`. Register `/api/webhooks/auth` with Auth and set `KRAKSTACK_AUTH_WEBHOOK_SECRET` to the signing secret it returns. Keep secrets out of `VITE_` variables.

## How Effect UI fits together

| Start here | What it does |
| --- | --- |
| [`src/server.ts`](src/server.ts) | Renders localized pages per request with the Effect UI Vite plugin and sends `/api/*` requests to Effect HTTP. |
| [`src/app/`](src/app), [`src/router.ts`](src/router.ts), [`src/routes/`](src/routes) | The app composes and hydrates the pages in `routes/`. The browser and server share one typed route table. Auth and admin pages load on the client. |
| [`src/api.ts`](src/api.ts), [`src/api-client.ts`](src/api-client.ts) | `TemplateApi` defines the HTTP contract. `TemplateApiClient` provides the typed client to feature layers. |
| [`src/components/`](src/components) | Holds shared UI, such as the locale and theme switchers. See [AGENTS.md](AGENTS.md#shared-components) for when to split behavior from rendering. |
| [`src/services/task/client/index.ts`](src/services/task/client/index.ts), [`client/components/`](src/services/task/client/components) | Define task Queries, Commands, and layers in `client/index.ts`. Keep forms and workspace UI in `client/components/` with their tests. |
| [`public/content/`](public/content), [`src/messages/`](src/messages) | Hold localized Markdown guides and Paraglide translation messages. Vite generates `src/paraglide/`; don't edit it directly. |

### Documentation

Add `public/content/en/<slug>.md` and `public/content/fr/<slug>.md` with YAML
frontmatter containing `title`, `description`, `section`, and `order`.
`introduction.md` is served at `/docs`. Other files use their relative path
under `/docs`; add `legacySlugs` for redirects. The template renders docs on
request, with no prerender step. The page passes `slug` and `locale` to the shared
`Docs` component. The [Docs service](src/lib/app-docs.server.ts) localizes URLs once
for documents, navigation, and search. The component's Query loads the article
and sidebar during SSR; live search uses the public API without starting the database.

### Workspace state

Keep local UI state in component Models, use Queries for server reads, and use Commands for writes. The task workspace scopes its cache and optimistic patches to the session and organization. Only the organization ID goes into the URL. The server checks it against the authenticated actor. Forms use native controls and Effect Schema; UI components use EffectCN primitives, KrakStack registry and Auth `/html` exports, and Tailwind CSS.

## API and integrations

- [Scalar API reference](http://localhost:3000/api/docs) and [OpenAPI spec](http://localhost:3000/api/openapi.json)
- [REST API guide](http://localhost:3000/docs/api-access) and [permissions reference](http://localhost:3000/docs/permissions). For operations that accept API keys, send the key in the `x-api-key` header.
- [MCP setup guide](http://localhost:3000/docs/mcp). The `/api/mcp` endpoint exposes read-only GET operations and forwards `x-api-key` for protected tools. It does not support OAuth sign-in.
- **CLI:** Set `VITE_SITE_URL` and, for protected operations, `KRAKSTACK_TEMPLATE_API_KEY`. Run `bun run cli --help` to discover commands and required inputs.

## Development commands

| Command | Description |
| --- | --- |
| `bun run dev` | Run Alchemy’s local stage to manage PostgreSQL and Auth registration and start Vite on port 3000 by default. |
| `bun run lint` | Run Oxlint. |
| `bun run test` | Run Vitest with a temporary PostgreSQL database. |
| `bun run test:watch` | Keep the test database running until watch mode exits. |
| `bun check` | Run TypeScript type checking. |
| `bun run build` | Build browser assets to `dist/client` and the server handler to `dist/server`. |
| `bun run start` | Serve the production build via Effect HTTP on `PORT` (default `3000`). |

For production, run `bun run build` followed by `bun run start`, or build the included [Dockerfile](Dockerfile). Supply the public `VITE_` settings at build time and server secrets at runtime. The Dockerfile also takes `VITE_KRAKSTACK_AUTH_URL` as a build argument for the server’s `KRAKSTACK_AUTH_URL`.

## Telemetry

Server telemetry is configured in [`src/api-handler.ts`](src/api-handler.ts); browser events and web vitals are configured in [`src/app/telemetry.ts`](src/app/telemetry.ts). To export telemetry, set `OTEL_SDK_DISABLED=false` and point `OTEL_EXPORTER_OTLP_ENDPOINT` at your OTLP/HTTP collector. The template does not provision a collector. Review consent requirements and apply payload and rate limits before exposing browser ingestion publicly.

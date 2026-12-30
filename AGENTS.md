# KrakStack Effect UI template

Read `AGENTS.md` and `AGENTS.effect-ui.md` in the `@krakstack` reference. If the reference is unavailable or stale, use the current [shared guide](https://github.com/krakcons/krakstack/blob/main/AGENTS.md) and [Effect UI HTML guide](https://github.com/krakcons/krakstack/blob/main/AGENTS.effect-ui.md) on GitHub. This template uses Effect UI HTML, not React, for application views.

## Local rules

- The Effect UI Vite plugin renders the shared `App` per request in `src/server.ts`; the browser hydrates it and navigation uses localized document URLs. Keep app composition in `src/app/`, the shared route table in `src/router.ts`, page components in `src/routes/`, and localized Markdown in `public/content/<locale>/`.
- Use native form controls and Effect Schema without Effect Form. Keep Queries, Commands and layers in `src/services/<name>/client/index.ts` and reusable views in `client/components/`. Scope authenticated queries and optimistic patches by session and organization. Client modules may import shared schemas and typed API contracts, not server implementations or database layers.
- Use `@krak-stack/registry/httpapi/toolkit` for read-only MCP and `@krak-stack/registry/httpapi/cli` for the CLI. Keep API authorization in force for both.

## Shared components

- Keep HTML-only components in one file unless another renderer or consumer needs the behavior or schemas separately. When splitting, use `schema.ts` for renderer-free types, `index.ts` for behavior, and `html/index.ts` for rendering and wiring. See `src/components/app-locale-switcher/` and `src/components/app-theme-switcher/`.

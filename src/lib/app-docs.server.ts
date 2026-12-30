import { BunFileSystem } from "@effect/platform-bun";
import { Docs } from "@krak-stack/registry/docs";
import { DocsApi } from "@krak-stack/registry/docs/api";
import { Layer } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { localizeHref } from "@/paraglide/runtime";

export const docsLayer = Docs.layer({
  contentDir: import.meta.env?.PROD ? "dist/client/content" : "public/content",
  cache: import.meta.env?.PROD ?? false,
  href: (path, locale) => localizeHref(path, { locale }),
}).pipe(Layer.provide(BunFileSystem.layer));

// Serve public reads alongside SSR without acquiring the private API's database.
export const docsHttpLayer = HttpApiBuilder.layer(DocsApi).pipe(
  Layer.provide(HttpApiBuilder.group(DocsApi, "docs", Docs.apiHandlers)),
);

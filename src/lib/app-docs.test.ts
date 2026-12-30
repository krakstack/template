import { describe, expect, it } from "@effect/vitest";
import { Docs } from "@krak-stack/registry/docs";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { HttpApi, HttpApiBuilder } from "effect/http-api";
import { DocsApiGroup } from "@krak-stack/registry/docs/api";
import { docsServiceLayer, docsRuntime } from "./app-docs.server";

const Api = HttpApi.make("TestApi").add(DocsApiGroup).prefix("/api");

describe.skipIf(!navigator.userAgent.startsWith("Bun/"))("Bun docs", () => {
  it.live("loads the docs and preserves overview aliases in both locales", () =>
    Effect.gen(function* () {
      const docsApi = HttpRouter.toWebHandler(
        HttpApiBuilder.layer(Api).pipe(
          Layer.provide(HttpApiBuilder.group(Api, "docs", Docs.apiHandlers)),
          Layer.provide(docsServiceLayer),
          Layer.provide(HttpServer.layerServices),
        ),
      );
      yield* Effect.addFinalizer(() => Effect.promise(() => docsApi.dispose()));
      const docs = yield* Docs;
      for (const locale of ["en", "fr"] as const) {
        const index = yield* docs.document(locale);
        expect(index.page?.path).toBe("/docs");
        expect(index.redirectTo).toBeUndefined();
        const alias = yield* docs.document(locale, "overview");
        expect(alias.redirectTo).toBe("/docs");
        expect((yield* docs.document(locale, "api-access")).page?.section).toBe(
          "integration",
        );
        expect((yield* docs.document(locale, "permissions")).page?.locale).toBe(
          locale,
        );
      }
      const response = yield* Effect.promise(() =>
        docsApi.handler(
          new Request("http://localhost/api/docs/search?locale=en&q=REST"),
        ),
      );
      expect(response.status).toBe(200);
      expect(yield* Effect.promise(() => response.json())).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ slug: "api-access" }),
        ]),
      );
    }).pipe(
      Effect.scoped,
      Effect.provide(docsServiceLayer),
      Effect.ensuring(Effect.promise(() => docsRuntime.dispose())),
    ),
  );
});

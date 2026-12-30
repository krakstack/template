import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServer } from "effect/http";
import { Docs } from "@krak-stack/registry/docs";
import { docsHttpLayer, docsLayer } from "./app-docs.server";

describe.skipIf(!navigator.userAgent.startsWith("Bun/"))("docs routing", () => {
  it("serves localized public search and overview aliases without database or auth layers", async () => {
    const api = HttpRouter.toWebHandler(
      docsHttpLayer.pipe(
        Layer.provide(docsLayer),
        Layer.provide(HttpServer.layerServices),
      ),
    );
    const get = async (path: string) => {
      const response = await api.handler(
        new Request(`http://localhost/api/docs/${path}`),
      );
      expect(response.status).toBe(200);
      return response.json();
    };
    try {
      for (const locale of ["en", "fr"]) {
        expect(
          await get(`document?locale=${locale}&slug=overview`),
        ).toMatchObject({
          redirectTo: `/${locale}/docs`,
        });
        expect(await get(`search?locale=${locale}&q=REST`)).toContainEqual(
          expect.objectContaining({
            slug: "api-access",
            path: `/${locale}/docs/api-access`,
          }),
        );
      }
    } finally {
      await api.dispose();
    }
  });

  it.effect(
    "localizes documents, navigation, and search through the same service",
    () =>
      Effect.gen(function* () {
        const docs = yield* Docs;
        const { page, links, redirectTo } = yield* docs.document(
          "fr",
          "overview",
        );
        expect(page?.path).toBe("/fr/docs");
        expect(redirectTo).toBe("/fr/docs");
        expect(links.map(({ path }) => path)).toContain("/fr/docs/permissions");
        expect(yield* docs.search("fr", "autorisations")).toContainEqual(
          expect.objectContaining({ path: "/fr/docs/permissions" }),
        );
      }).pipe(Effect.provide(docsLayer)),
  );

  it.effect("does not redirect the docs index or an unmatched slug", () =>
    Effect.gen(function* () {
      const docs = yield* Docs;
      const index = yield* docs.document("fr");
      expect(index.page?.path).toBe("/fr/docs");
      expect(index.redirectTo).toBeUndefined();

      const missing = yield* docs.document("fr", "Invalid Slug");
      expect(missing.page).toBeUndefined();
      expect(missing.redirectTo).toBeUndefined();
    }).pipe(Effect.provide(docsLayer)),
  );
});

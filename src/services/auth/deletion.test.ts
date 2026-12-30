import { Hex } from "effect/encoding";
import { describe, expect, it } from "@effect/vitest";
import { AuthMiddleware } from "@krak-stack/auth/server";
import type {
  AccountDeletionData,
  OrganizationDeletionData,
} from "@krak-stack/auth/schema";
import { ConfigProvider, DateTime, Effect, Redacted } from "effect";
import { HttpRouter, HttpServerRequest } from "effect/http";
import { SqlClient } from "effect/sql";
import { testDatabase } from "../../../tests/database-layer";
import { onDeleteUser, onDeleteOrganization } from "./deletion";

type DeletionData = (
  | Omit<typeof AccountDeletionData.Type, "projectId">
  | Omit<typeof OrganizationDeletionData.Type, "projectId">
) & { readonly projectId?: string };

describe("auth deletion webhooks", () => {
  const receiver = HttpRouter.toHttpEffect(
    AuthMiddleware.layer({ onDeleteUser, onDeleteOrganization }),
  );

  it.effect("fails setup without a signing secret", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(Effect.asVoid(receiver));
      expect(String(error)).toContain("KRAKSTACK_AUTH_WEBHOOK_SECRET");
    }).pipe(
      Effect.scoped,
      Effect.provide([
        testDatabase,
        ConfigProvider.layer(
          ConfigProvider.fromUnknown({
            VITE_KRAKSTACK_AUTH_PROJECT_ID: "test-project",
          }),
        ),
      ]),
    ),
  );

  it.effect("rejects a configured but invalid signing secret", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(Effect.asVoid(receiver));
      expect(error._tag).toBe("AuthWebhookConfigurationError");
    }).pipe(
      Effect.scoped,
      Effect.provide([
        testDatabase,
        ConfigProvider.layer(
          ConfigProvider.fromUnknown({
            VITE_KRAKSTACK_AUTH_PROJECT_ID: "test-project",
            KRAKSTACK_AUTH_WEBHOOK_SECRET: "too-short",
          }),
        ),
      ]),
    ),
  );

  it.effect(
    "cleans only the target identity, commits with receipts, and retries failed cleanup",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        const projectId = crypto.randomUUID();
        const userId = crypto.randomUUID();
        const otherUserId = crypto.randomUUID();
        const orgId = crypto.randomUUID();
        const otherOrgId = crypto.randomUUID();
        const secret = "test-signing-secret-at-least-32-characters";
        let fail = true;
        let calls = 0;
        const http = yield* HttpRouter.toHttpEffect(
          AuthMiddleware.layer({
            projectId,
            webhookSecret: Redacted.make(secret),
            onDeleteUser: (data) =>
              Effect.gen(function* () {
                calls++;
                yield* onDeleteUser(data);
                if (fail) return yield* Effect.fail("simulated failure");
              }),
            onDeleteOrganization,
          }),
        );
        yield* Effect.addFinalizer(() =>
          Effect.gen(function* () {
            yield* sql`DELETE FROM tasks WHERE organization_id IN (${orgId}, ${otherOrgId})`;
            yield* sql`DELETE FROM webhook_receipts WHERE receiver = ${`krakstack-auth:${projectId}`}`;
          }).pipe(Effect.orDie),
        );
        for (const organizationId of [orgId, otherOrgId]) {
          for (const id of [userId, otherUserId]) {
            yield* sql`INSERT INTO tasks (user_id, organization_id, title) VALUES (${id}, ${organizationId}, 'test task')`;
          }
        }
        const timestamp = DateTime.formatIso(yield* DateTime.now);
        const encoder = new TextEncoder();
        const key = yield* Effect.promise(() =>
          crypto.subtle.importKey(
            "raw",
            encoder.encode(secret),
            { name: "HMAC", hash: "SHA-256" },
            false,
            ["sign"],
          ),
        );
        const signed = Effect.fn("WebhookTest.sign")(function* (
          event: string,
          data: DeletionData,
          id = crypto.randomUUID(),
        ) {
          const body = JSON.stringify({
            event,
            data: { projectId, ...data },
          });
          return {
            body,
            headers: {
              "webhook-id": id,
              "webhook-timestamp": timestamp,
              "webhook-signature": Hex.encode(
                new Uint8Array(
                  yield* Effect.promise(() =>
                    crypto.subtle.sign(
                      "HMAC",
                      key,
                      encoder.encode(`${id}.${timestamp}.${body}`),
                    ),
                  ),
                ),
              ),
            },
          };
        });
        const post = (input: Effect.Success<ReturnType<typeof signed>>) =>
          http.pipe(
            Effect.provideService(
              HttpServerRequest.HttpServerRequest,
              HttpServerRequest.fromWeb(
                new Request("https://example.test/api/webhooks/auth", {
                  method: "POST",
                  ...input,
                }),
              ),
            ),
          );
        const account = yield* signed("user.deletion_requested", {
          userId,
          scope: "account",
        });
        expect(
          (yield* post({
            ...account,
            headers: { ...account.headers, "webhook-signature": "invalid" },
          })).status,
        ).toBe(401);
        expect(
          (yield* post(
            yield* signed("user.deletion_requested", {
              projectId: "wrong",
              userId,
              scope: "account",
            }),
          )).status,
        ).toBe(400);
        expect(calls).toBe(0);
        expect((yield* post(account)).status).toBe(500);
        expect(
          yield* sql`SELECT id FROM tasks WHERE user_id = ${userId}`,
        ).toHaveLength(2);
        expect(
          yield* sql`SELECT event_id FROM webhook_receipts WHERE receiver = ${`krakstack-auth:${projectId}`}`,
        ).toHaveLength(0);
        fail = false;
        expect((yield* post(account)).status).toBe(204);
        expect((yield* post(account)).status).toBe(204);
        expect(calls).toBe(2);
        expect(
          yield* sql`SELECT id FROM tasks WHERE user_id = ${userId}`,
        ).toHaveLength(0);
        expect(
          yield* sql`SELECT id FROM tasks WHERE organization_id IN (${orgId}, ${otherOrgId})`,
        ).toHaveLength(4);
        expect(
          yield* sql`SELECT id FROM tasks WHERE user_id = ${otherUserId}`,
        ).toHaveLength(2);
        expect(
          (yield* post(
            yield* signed(
              "user.deletion_requested",
              { userId: otherUserId, scope: "account" },
              account.headers["webhook-id"],
            ),
          )).status,
        ).toBe(409);
        const organization = yield* signed("organization.deletion_requested", {
          organizationId: orgId,
          scope: "organization",
        });
        expect((yield* post(organization)).status).toBe(204);
        expect((yield* post(organization)).status).toBe(204);
        expect(
          yield* sql`SELECT id FROM tasks WHERE organization_id = ${orgId}`,
        ).toHaveLength(0);
        expect(
          yield* sql`SELECT id FROM tasks WHERE organization_id = ${otherOrgId}`,
        ).toHaveLength(2);
      }).pipe(Effect.scoped, Effect.provide(testDatabase)),
  );
});

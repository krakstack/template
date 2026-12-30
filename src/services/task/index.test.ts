import { describe, expect, it } from "@effect/vitest";
import { Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { testDatabase } from "../../../tests/database-layer";
import { Tasks } from ".";

const orgA = `test-org-${crypto.randomUUID()}`;
const orgB = `test-org-${crypto.randomUUID()}`;
const cleanup = Layer.effectDiscard(
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* Effect.addFinalizer(() =>
      sql`DELETE FROM tasks WHERE organization_id IN (${orgA}, ${orgB})`.pipe(
        Effect.orDie,
      ),
    );
  }),
);
const layer = Layer.merge(Tasks.layer, cleanup).pipe(
  Layer.provideMerge(testDatabase),
);

describe("organization tasks", () => {
  it.effect("scopes task reads and mutations to the organization", () =>
    Effect.gen(function* () {
      const tasks = yield* Tasks;
      const task = yield* tasks.create({
        organizationId: orgA,
        member: null,
        payload: { title: "Organization task" },
      });
      expect(task.userId).toBeNull();
      const foreign = { organizationId: orgB, id: task.id, member: null };
      expect(yield* tasks.find(foreign)).toEqual([]);
      expect(Option.isNone(yield* tasks.findOne(foreign))).toBe(true);
      expect(
        Option.isNone(
          yield* tasks.update({
            ...foreign,
            payload: { completed: true },
          }),
        ),
      ).toBe(true);
      expect(Option.isNone(yield* tasks.delete(foreign))).toBe(true);
      const owned = { ...foreign, organizationId: orgA };
      const updated = yield* tasks.update({
        ...owned,
        payload: { completed: true },
      });
      expect(Option.getOrThrow(updated).completed).toBe(true);
      expect(Option.isSome(yield* tasks.delete(owned))).toBe(true);
    }).pipe(Effect.provide(layer)),
  );

  it.effect("rolls back a task write with its caller transaction", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const tasks = yield* Tasks;
      const result = yield* sql
        .withTransaction(
          tasks
            .create({
              organizationId: orgA,
              member: null,
              payload: { title: "Rolled back task" },
            })
            .pipe(Effect.andThen(Effect.fail("rollback"))),
        )
        .pipe(Effect.result);
      expect(result._tag).toBe("Failure");
      expect(yield* tasks.find({ organizationId: orgA })).toEqual([]);
    }).pipe(Effect.provide(layer)),
  );
});

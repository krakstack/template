import { Effect, Layer, Schema } from "effect";
import { Command, Component, Query, UiSchema } from "effect/ui";
import { TemplateApiClient } from "@/api-client";
import { CreateTaskSchema, TaskOwnerSchema, TaskSchema } from "../schema";

export const Operation = UiSchema.TaggedEnum({
  Create: { payload: CreateTaskSchema },
  Edit: { id: Schema.String, payload: CreateTaskSchema },
  Toggle: { id: Schema.String, completed: Schema.Boolean },
  Delete: { id: Schema.String },
}).annotate({ identifier: "TaskOperation" });

export const TaskScope = TaskOwnerSchema.mapFields((fields) => ({
  ...fields,
  scopeKey: Schema.NonEmptyString,
})).annotate({ identifier: "TaskClientScope" });

export class Tasks extends Query.Service<Tasks>()("Workspace/Tasks", {
  args: TaskScope,
  success: Schema.Array(TaskSchema),
  error: Schema.Defect(),
  staleTime: "30 seconds",
  persist: false,
}) {
  static readonly layer = this.toLayer(({ organizationId }) =>
    Effect.flatMap(TemplateApiClient, (client) =>
      client.tasks.listTasks({ params: { organizationId } }),
    ),
  );
}

export const RefreshTasks = Command.make(
  "Workspace/RefreshTasks",
  { args: TaskScope },
  (args) => Tasks.invalidate(args).pipe(Effect.as(Component.noop)),
);

export class MutateTask extends Command.Service<MutateTask>()(
  "Workspace/MutateTask",
  {
    args: {
      ...TaskScope.fields,
      operation: Operation,
      issuedAt: Schema.DateFromString,
    },
    success: Schema.Boolean,
    error: Schema.Defect(),
    optimistic: ({ organizationId, scopeKey, operation, issuedAt }) => [
      Tasks.patch({ organizationId, scopeKey }, (tasks) => {
        switch (operation._tag) {
          case "Create":
            return [
              {
                id: "optimistic-new-task",
                userId: "optimistic",
                organizationId,
                title: operation.payload.title,
                description: operation.payload.description ?? null,
                completed: false,
                createdAt: issuedAt,
                updatedAt: issuedAt,
              },
              ...tasks,
            ];
          case "Edit":
            return tasks.map((task) =>
              task.id === operation.id
                ? {
                    ...task,
                    title: operation.payload.title,
                    description: operation.payload.description ?? null,
                    updatedAt: issuedAt,
                  }
                : task,
            );
          case "Toggle":
            return tasks.map((task) =>
              task.id === operation.id
                ? {
                    ...task,
                    completed: operation.completed,
                    updatedAt: issuedAt,
                  }
                : task,
            );
          case "Delete":
            return tasks.filter((task) => task.id !== operation.id);
        }
      }),
    ],
  },
) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { tasks } = yield* TemplateApiClient;
      return ({ organizationId, operation }) =>
        Effect.gen(function* () {
          switch (operation._tag) {
            case "Create":
              return yield* tasks.createTask({
                params: { organizationId },
                payload: operation.payload,
              });
            case "Edit":
            case "Toggle":
              return yield* tasks.updateTask({
                params: { organizationId, id: operation.id },
                payload:
                  operation._tag === "Toggle"
                    ? { completed: operation.completed }
                    : {
                        title: operation.payload.title,
                        description: operation.payload.description ?? null,
                      },
              });
            case "Delete":
              return yield* tasks.deleteTask({
                params: { organizationId, id: operation.id },
              });
          }
        }).pipe(Effect.as(true));
    }),
  );
}

export const tasksBrowserLayer = (baseUrl?: string) =>
  Layer.mergeAll(Tasks.layer, MutateTask.layer).pipe(
    Layer.provide(TemplateApiClient.layer(baseUrl)),
  );

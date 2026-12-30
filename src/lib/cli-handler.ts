import { BunRuntime, BunServices } from "@effect/platform-bun";
import { Config, Data, Effect, Layer, Option, Schema, Stdio } from "effect";
import { FetchHttpClient } from "effect/http";
import { makeHttpApiCli } from "@krak-stack/registry/httpapi/cli";
import { HttpApiAdapter } from "@krak-stack/registry/httpapi/adapter";
import { Otlp } from "@krak-stack/registry/opentelemetry";

import { TemplateApi } from "@/api";
import { authClientLayer } from "@/services/auth/client";

const adapterLayer = Layer.unwrap(
  Effect.gen(function* () {
    const baseUrl = yield* Config.URL("VITE_SITE_URL");
    const apiKey = yield* Config.option(
      Config.schema(
        Schema.Redacted(Schema.NonEmptyString),
        "KRAKSTACK_TEMPLATE_API_KEY",
      ),
    );

    return HttpApiAdapter.layer({
      api: TemplateApi,
      baseUrl: baseUrl.toString(),
      methods: ["get", "post", "put", "patch", "delete"],
    }).pipe(
      Layer.provide(
        authClientLayer(Option.getOrUndefined(apiKey)).pipe(
          Layer.provide(FetchHttpClient.layer),
        ),
      ),
    );
  }),
);

class CliCommandError extends Data.TaggedError("CliCommandError")<{
  readonly cause: unknown;
}> {}
const runCommand = <A, E, R>(
  run: (args: ReadonlyArray<string>) => Effect.Effect<A, E, R>,
  args: ReadonlyArray<string>,
) =>
  Effect.mapError(
    Effect.suspend(() => run(args)),
    (cause) => new CliCommandError({ cause }),
  );

export const runCli = (args?: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const { run } = yield* makeHttpApiCli();
    yield* runCommand(
      run,
      args ?? (yield* Stdio.Stdio.use((stdio) => stdio.args)),
    );
  }).pipe(
    Effect.withSpan("cli.run"),
    Effect.provide(
      adapterLayer.pipe(
        Layer.provideMerge(BunServices.layer),
        Layer.provideMerge(Otlp.layer),
      ),
    ),
    BunRuntime.runMain,
  );

if (import.meta.main) runCli();

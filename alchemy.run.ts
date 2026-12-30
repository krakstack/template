import * as Docker from "@alchemy.run/docker";
import * as KrakstackAuth from "@krak-stack/auth/alchemy";
import * as Alchemy from "alchemy";
import * as Command from "alchemy/Command";
import { Config, Effect, Layer } from "effect";
import { postgres } from "./stacks/postgres";

export default Alchemy.Stack(
  "KrakStackTemplate",
  {
    providers: Layer.mergeAll(
      Docker.providers(),
      Alchemy.RandomProvider(),
      Command.providers(),
      KrakstackAuth.providers({
        url: Effect.runSync(
          Config.String("KRAKSTACK_AUTH_ADMIN_URL").pipe(
            Config.withDefault("http://localhost:3001"),
          ),
        ),
      }),
    ),
    state: Alchemy.localState(),
  },
  Effect.gen(function* () {
    const databasePort = yield* Config.Port("POSTGRES_PORT").pipe(
      Config.withDefault(15432),
    );
    const database = yield* postgres("app", databasePort);

    const port = yield* Config.Port("PORT").pipe(Config.withDefault(3000));
    const site = new URL(
      yield* Config.String("VITE_SITE_URL").pipe(
        Config.withDefault(`http://localhost:${port}`),
      ),
    );
    const auth = yield* KrakstackAuth.App("Template", {
      name: "KrakStack Template",
      origin: site.origin,
    });
    const app = yield* Command.Dev("App", {
      command: "bun --bun vite dev --strictPort",
      port,
      env: {
        ...auth.env,
        DATABASE_URL: database,
        APP_SECRET: yield* Alchemy.makeRandom("APP_SECRET"),
        VITE_SITE_URL: site.origin,
        OTEL_SERVICE_NAME: "krakstack-template-local",
        OTEL_SDK_DISABLED: "true",
        OTEL_EXPORTER_OTLP_ENDPOINT: "http://localhost:4318",
      },
    });
    return { url: app.url };
  }),
);

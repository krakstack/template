import { ConfigProvider, Layer } from "effect";
import { inject } from "vitest";
import { databaseLayer } from "@/db";

export const testDatabase = databaseLayer.pipe(
  Layer.provide(
    ConfigProvider.layer(
      ConfigProvider.fromUnknown({ DATABASE_URL: inject("databaseUrl") }),
    ),
  ),
);

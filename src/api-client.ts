import { Context, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { HttpApi, HttpApiClient } from "effect/http-api";
import { TasksApiGroup } from "./services/task/api.group";

// Use the shared endpoint contract without bundling AuthMiddleware's webhook
// and Postgres layers. TemplateApi still enforces authentication on the server.
const browserApi = HttpApi.make("TemplateBrowserApi")
  .add(TasksApiGroup)
  .prefix("/api");

export class TemplateApiClient extends Context.Service<TemplateApiClient>()(
  "TemplateApiClient",
  { make: HttpApiClient.make(browserApi) },
) {
  static readonly layer = (baseUrl?: string) =>
    Layer.effect(
      TemplateApiClient,
      HttpApiClient.make(browserApi, { baseUrl }),
    ).pipe(Layer.provide(FetchHttpClient.layer));
}

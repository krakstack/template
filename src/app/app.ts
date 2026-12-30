import { Layer, Schema } from "effect";
import { Component, Head } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";
import { DocsLocale } from "@krak-stack/registry/docs/api";
import { AuthLoading } from "./auth-provider";
import { NotFoundPage } from "@/routes/not-found";
import { pageHead } from "./page-head";
import { DocsPage, HomePage } from "@/routes/public";
import { AppRoute, documentLocation } from "@/router";

const AdminPage = Component.lazy("AdminPage", () => import("@/routes/admin").then(({ AdminPage }) => AdminPage));
const AuthPage = Component.lazy("AuthPage", () => import("@/routes/auth").then(({ AuthPage }) => AuthPage));

const Workspace = Html.component({
  name: "Workspace",
  props: Schema.Struct({ admin: Schema.Boolean }).annotate({ identifier: "WorkspaceProps" }),
  model: Schema.Null,
  message: Schema.Never,
  restore: false,
}).make({
  init: () => null,
  update: () => null,
  view: (h) => {
    const location = globalThis.window?.location;
    if (!location) return AuthLoading(h);
    const props = documentLocation(location.href);
    return (h.props.admin ? AdminPage : AuthPage)(h, { props, fallback: () => AuthLoading(h) });
  },
}).pipe(Component.provide(Layer.empty, { server: false }));

export const AppProps = Schema.Struct({
  route: AppRoute,
  locale: Schema.optionalKey(DocsLocale),
  article: Schema.optionalKey(Schema.Struct({
    title: Schema.String,
    description: Schema.String,
  })),
}).annotate({ identifier: "AppProps" });

export const App = Html.component({
  name: "App",
  props: AppProps,
  model: Schema.Null,
  message: Schema.Never,
  restore: false,
}).make({
  init: () => null,
  update: () => null,
  head: ({ props }) => props.article ? [
    Head.title(props.article.title),
    HtmlHead.lang(props.locale ?? "en"),
    HtmlHead.meta({ name: "description", content: props.article.description }),
  ] : pageHead(),
  view: (h) => {
    const workspace = (admin: boolean) => Workspace(h, {
      props: { admin },
      fallback: () => AuthLoading(h),
    });
    return AppRoute.match(h.props.route, {
      Home: () => HomePage(h, {}),
      Docs: ({ params }) => {
        const slug = params["*"];
        return DocsPage(h, { props: {
          locale: h.props.locale ?? "en",
          ...(slug && { slug }),
        } });
      },
      NotFound: () => NotFoundPage(h, {}),
      LegacyAuth: () => workspace(false),
      Admin: () => workspace(true),
      SignIn: () => workspace(false),
      TwoFactor: () => workspace(false),
      ResetPassword: () => workspace(false),
      VerifyEmail: () => workspace(false),
    });
  },
});

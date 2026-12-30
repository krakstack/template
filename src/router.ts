import { Option } from "effect";
import { Route } from "effect/ui";
import { DEFAULT_PAGE_SIZE } from "@krak-stack/registry/query";
import { deLocalizeUrl } from "@/paraglide/runtime";

export const AppRoute = Route.union({
  Admin: Route.make("/admin"),
  SignIn: Route.make("/sign-in"),
  TwoFactor: Route.make("/2fa"),
  ResetPassword: Route.make("/reset-password"),
  VerifyEmail: Route.make("/verify-email"),
  Home: Route.make("/"),
  Docs: Route.make("/docs/*"),
  LegacyAuth: Route.make("/auth"),
  NotFound: Route.make("/*"),
});

export const documentLocation = (url: string | URL) => {
  const location = deLocalizeUrl(url);
  const pathname = location.pathname.replace(/\/+$/, "") || "/";
  if (pathname === "/admin") {
    // Keep defaults out of sign-in callbacks without rewriting signed auth URLs.
    const params = location.searchParams;
    if (params.get("page") === "0") params.delete("page", "0");
    const size = String(DEFAULT_PAGE_SIZE);
    if (params.get("pageSize") === size) params.delete("pageSize", size);
    return { pathname, search: location.search, hash: location.hash };
  }
  return { pathname, search: location.search };
};

export const pageLocation = (url: string | URL) => {
  const props = documentLocation(url);
  const route = Option.getOrUndefined(AppRoute.parse(props.pathname));
  return { route: route ?? AppRoute.NotFound({ params: { "*": "" } }), ...props };
};

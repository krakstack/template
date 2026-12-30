import { expect, it } from "@effect/vitest";
import { DEFAULT_PAGE_SIZE } from "@krak-stack/registry/query";
import { pageLocation } from "./router";

it.each([
  ["/fr/", "Home", "/"],
  ["/fr/auth/?redirect=%2Fadmin", "LegacyAuth", "/auth"],
  ["/en/sign-in", "SignIn", "/sign-in"],
  ["/fr/2fa", "TwoFactor", "/2fa"],
  ["/reset-password?token=abc%2B123", "ResetPassword", "/reset-password"],
  ["/verify-email", "VerifyEmail", "/verify-email"],
  ["/fr/admin/", "Admin", "/admin"],
  ["/docs", "Docs", "/docs"],
  ["/fr/docs/permissions/", "Docs", "/docs/permissions"],
  ["/docs-other", "NotFound", "/docs-other"],
])("classifies %s after stripping its locale and trailing slash", (url, kind, pathname) => {
  const location = new URL(url, "https://example.com");
  expect(pageLocation(location)).toMatchObject({
    route: { _tag: kind },
    pathname,
    search: location.search,
  });
});

it("drops only default pagination from the admin return destination", () => {
  expect(pageLocation(`https://example.com/fr/admin?page=0&pageSize=${DEFAULT_PAGE_SIZE}&filter=open#tasks`))
    .toMatchObject({ pathname: "/admin", search: "?filter=open", hash: "#tasks" });
  expect(pageLocation("https://example.com/en/admin?page=2&pageSize=15"))
    .toMatchObject({ search: "?page=2&pageSize=15" });
});

it("preserves the original encoding and parameters on auth routes", () => {
  const search = `?page=0&pageSize=${DEFAULT_PAGE_SIZE}&token=a%20b%2Bc`;
  expect(pageLocation(`https://example.com/fr/sign-in${search}`).search).toBe(search);
});

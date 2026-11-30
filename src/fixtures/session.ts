import { expect } from "@playwright/test";
import { test as userTest } from "./user";

/**
 * Starts each test signed in as its own `account`, over the API instead of the
 * login form. The session is the JWT in localStorage["token"] plus an HttpOnly
 * refresh cookie, and both are loaded before any page opens (notes/vikunja-api.md,
 * sections 3 and 4).
 *
 * It overrides `context`, not `storageState`: `request` takes its baseURL from
 * the context options, which include storageState, so a storageState fixture
 * that uses `request` fails with "Invalid URL".
 */
export const test = userTest.extend({
  context: async ({ context, account, request, baseURL }, use) => {
    if (!baseURL) throw new Error("baseURL must be set in playwright.config.ts");

    const res = await request.post("/api/v1/login", {
      data: { username: account.username, password: account.password },
    });
    expect(res.status(), "signing the test's own user in over the API").toBe(200);
    const { token } = (await res.json()) as { token: string };
    const { cookies } = await request.storageState();

    await context.setStorageState({
      cookies,
      origins: [
        {
          origin: new URL(baseURL).origin,
          localStorage: [{ name: "token", value: token }],
        },
      ],
    });
    await use(context);
  },
});

export { expect };

import { expect, type APIRequestContext } from "@playwright/test";
import { VikunjaClient } from "@api/vikunja-client";
import { test as userTest } from "./user";

type SessionFixtures = {
  token: string;
  api: APIRequestContext;
  vikunja: VikunjaClient;
};

/**
 * Signs each test's own `account` in once over the API, and shares that one login:
 * - `token`: the JWT from POST /api/v1/login.
 * - `context`: the browser starts signed in, with the JWT in localStorage["token"] and
 *   the refresh cookie that the same login left on `request` (notes/vikunja-api.md,
 *   sections 3 and 4).
 * - `api`: an APIRequestContext that sends `Authorization: Bearer <token>`, for setup
 *   and read-backs. It does not refresh, so it stops working 10 minutes into a test.
 * - `vikunja`: the typed client over `api` (src/api/vikunja-client.ts), for setup
 *   and read-backs. To assert on a raw response, use `api` directly.
 *
 * It overrides `context`, not `storageState`: `request` takes its baseURL from the
 * context options, which include storageState, so a storageState fixture that uses
 * `request` fails with "Invalid URL".
 */
export const test = userTest.extend<SessionFixtures>({
  token: async ({ account, request }, use) => {
    const res = await request.post("/api/v1/login", {
      data: { username: account.username, password: account.password },
    });
    expect(res.status(), "signing the test's own user in over the API").toBe(
      200,
    );
    const { token } = (await res.json()) as { token: string };
    await use(token);
  },

  context: async ({ context, token, request, baseURL }, use) => {
    if (!baseURL)
      throw new Error("baseURL must be set in playwright.config.ts");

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

  api: async ({ playwright, token, baseURL }, use) => {
    const api = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { Authorization: `Bearer ${token}` },
    });
    await use(api);
    await api.dispose();
  },

  vikunja: async ({ api }, use) => {
    await use(new VikunjaClient(api));
  },
});

export { expect };

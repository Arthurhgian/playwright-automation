import { InboxPage } from "@pages/inbox-page";
import { test as sessionTest } from "./session";

/**
 * Adds `inbox`, the Inbox page object for the test's signed-in page. It doesn't
 * navigate: a test that sets data up over the API has to do that before the page
 * loads, so it calls `inbox.open()` when it's ready.
 */
export const test = sessionTest.extend<{ inbox: InboxPage }>({
  inbox: async ({ page }, use) => {
    await use(new InboxPage(page));
  },
});

export { expect } from "./session";

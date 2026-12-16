import { test, expect } from "@fixtures/inbox";

test("a signed-in user can add a task to their Inbox", async ({
  inbox,
  page,
  account,
}) => {
  // Plain on purpose: quick-add strips *labels, +projects, !priority and date
  // words out of titles (notes/vikunja-api.md, section 5).
  const title = `qa task ${account.username}`;

  await inbox.open();
  await inbox.addTask(title);
  await expect(inbox.task(title)).toBeVisible();

  // The page lists a task as soon as the server answers 201, even one that
  // stored nothing. After a reload the list comes from the server, so this
  // only passes if the task was really saved.
  await page.reload();
  await expect(inbox.task(title)).toBeVisible();
});

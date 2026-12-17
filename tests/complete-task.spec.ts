import { aTask } from "@builders/task";
import { test, expect } from "@fixtures/inbox";

test("a signed-in user can complete a task in their Inbox", async ({
  inbox,
  vikunja,
}) => {
  // Set up over the API: adding a task through the UI is add-task's subject.
  const inboxProject = await vikunja.inboxProject();
  const task = await vikunja.createTask(inboxProject.id, aTask());

  await inbox.open();
  await inbox.complete(task.title);
  await expect(inbox.doneCheckbox(task.title)).toBeChecked();

  await expect
    .poll(async () => (await vikunja.getTask(task.id)).done, {
      message: "the server has the task marked done",
    })
    .toBe(true);
});

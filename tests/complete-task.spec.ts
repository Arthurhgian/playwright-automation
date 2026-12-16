import { test, expect } from "@fixtures/inbox";

test("a signed-in user can complete a task in their Inbox", async ({
  inbox,
  account,
  api,
}) => {
  // Set up over the API: adding a task through the UI is add-task's subject.
  const projects = await api.get("/api/v1/projects");
  expect(projects.status(), "listing the user's projects").toBe(200);
  const inboxProject = (
    (await projects.json()) as { id: number; title: string }[]
  ).find((project) => project.id > 0 && project.title === "Inbox");
  if (!inboxProject)
    throw new Error(
      "a new user has an Inbox (notes/vikunja-api.md, section 2)",
    );

  const title = `qa task ${account.username}`;
  const created = await api.put(`/api/v1/projects/${inboxProject.id}/tasks`, {
    data: { title },
  });
  expect(created.status(), "creating the task over the API").toBe(201);
  const { id } = (await created.json()) as { id: number };

  await inbox.open();
  await inbox.complete(title);
  await expect(inbox.doneCheckbox(title)).toBeChecked();

  await expect
    .poll(
      async () => {
        const res = await api.get(`/api/v1/tasks/${id}`);
        return ((await res.json()) as { done: boolean }).done;
      },
      { message: "the server has the task marked done" },
    )
    .toBe(true);
});

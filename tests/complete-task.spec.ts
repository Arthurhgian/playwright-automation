import { test, expect } from "@fixtures/session";

test("a signed-in user can complete a task in their Inbox", async ({
  page,
  account,
  api,
}) => {
  // Set up over the API: adding a task through the UI is add-task's subject.
  const projects = await api.get("/api/v1/projects");
  expect(projects.status(), "listing the user's projects").toBe(200);
  const inbox = (
    (await projects.json()) as { id: number; title: string }[]
  ).find((project) => project.id > 0 && project.title === "Inbox");
  if (!inbox)
    throw new Error(
      "a new user has an Inbox (notes/vikunja-api.md, section 2)",
    );

  const title = `qa task ${account.username}`;
  const created = await api.put(`/api/v1/projects/${inbox.id}/tasks`, {
    data: { title },
  });
  expect(created.status(), "creating the task over the API").toBe(201);
  const { id } = (await created.json()) as { id: number };

  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Projects" })
    .getByRole("link", { name: "Inbox", exact: true })
    .click();
  await expect(
    page
      .getByRole("banner", { name: "main navigation" })
      .getByText("Inbox", { exact: true }),
  ).toBeVisible();

  const done = page.getByRole("checkbox", { name: `Mark '${title}' as done` });
  // The real input is visually hidden (is-sr-only), so no pointer can land on it.
  // A user clicks the label drawn around it; then check the input's state.
  await page.locator("label").filter({ has: done }).click();
  await expect(done).toBeChecked();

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

import { aTask } from "@builders/task";
import { test, expect } from "@fixtures/session";

// Each request is sent twice in a row, then the state is read back
// (notes/vikunja-api.md, section 8). The repeated requests go through `api`,
// so the test sees every response; the client only sets up and reads state.

test("creating the same task twice makes two tasks, though it's a PUT", async ({
  api,
  vikunja,
}) => {
  const { id } = await vikunja.inboxProject();
  const { title } = aTask();
  for (const attempt of [1, 2]) {
    const res = await api.put(`/api/v1/projects/${id}/tasks`, {
      data: { title },
      headers: { "Idempotency-Key": title },
    });
    expect(res.status(), `create attempt ${attempt}`).toBe(201);
  }
  const copies = (await vikunja.tasks()).filter((t) => t.title === title);
  expect(copies, "tasks with the repeated title").toHaveLength(2);
});

test("deleting a task twice leaves it deleted: 200, then 404", async ({
  api,
  vikunja,
}) => {
  const { id } = await vikunja.inboxProject();
  const task = await vikunja.createTask(id, aTask());
  const first = await api.delete(`/api/v1/tasks/${task.id}`);
  expect(first.status(), "the first delete").toBe(200);
  const second = await api.delete(`/api/v1/tasks/${task.id}`);
  expect(second.status(), "the second delete").toBe(404);
  const ids = (await vikunja.tasks()).map((t) => t.id);
  expect(ids, "the user's task ids").not.toContain(task.id);
});

test("updating a task twice with the same body leaves the same state", async ({
  api,
  vikunja,
}) => {
  const { id } = await vikunja.inboxProject();
  const task = await vikunja.createTask(id, aTask());
  const update = { title: task.title, done: true };

  const first = await api.post(`/api/v1/tasks/${task.id}`, { data: update });
  expect(first.status(), "the first update").toBe(200);
  const afterOne = await vikunja.getTask(task.id);

  const second = await api.post(`/api/v1/tasks/${task.id}`, { data: update });
  expect(second.status(), "the second update").toBe(200);
  const afterTwo = await vikunja.getTask(task.id);

  // `updated` moves on every write (section 8), so compare what the update set.
  expect(afterTwo, "the task after the repeat").toMatchObject({
    title: afterOne.title,
    done: true,
    done_at: afterOne.done_at,
  });
});

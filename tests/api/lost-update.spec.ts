import { aTask } from "@builders/task";
import { test, expect } from "@fixtures/session";

// Two clients update the same task from the same read (notes/vikunja-api.md,
// section 9). The order is fixes (read, read, write, write), so the overlap
// happens on every run instead of depending on timing.

test("a stale update overwrites a newer one: last writer wins", async ({
  api,
  vikunja,
}) => {
  const { id } = await vikunja.inboxProject();
  const task = await vikunja.createTask(id, aTask({ description: "original" }));

  const copyA = await vikunja.getTask(task.id);
  const copyB = await vikunja.getTask(task.id);

  const writeA = await api.post(`/api/v1/tasks/${task.id}`, {
    data: { ...copyA, description: "from A" },
  });
  expect(writeA.status(), "A's update").toBe(200);

  // B sends its stale copy with a precondition it can't meet. A server with
  // optimistic locking would refuse this with 412 (or 409).
  const writeB = await api.post(`/api/v1/tasks/${task.id}`, {
    data: { ...copyB, priority: 4 },
    headers: { "If-Match": '"stale"' },
  });
  expect(writeB.status(), "B's update from a stale copy").toBe(200);

  expect(
    await vikunja.getTask(task.id),
    "the task after both writes",
  ).toMatchObject({
    description: "original",
    priority: 4,
  });
});

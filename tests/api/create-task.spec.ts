import { test, expect } from "@fixtures/session";

// What PUT /api/v1/projects/<id>/tasks rejects (notes/vikunja-api.md, section 7).
// These assert on raw responses, so they send with `api`: the client's
// createTask() expects 201 and would throw first.

test("a task without a title is rejected", async ({ api, vikunja }) => {
  const { id } = await vikunja.inboxProject();
  for (const data of [{}, { title: "" }]) {
    const res = await api.put(`/api/v1/projects/${id}/tasks`, { data });
    const body = JSON.stringify(data);
    expect(res.status(), `creating a task with ${body}`).toBe(400);
    expect(await res.json(), `the error code for ${body}`).toMatchObject({
      code: 4001,
    });
  }
});

test("a task in a project that doesn't exist is rejected", async ({ api }) => {
  const res = await api.put("/api/v1/projects/999999/tasks", {
    data: { title: "x" },
  });
  expect(res.status(), "creating a task in project 999999").toBe(404);
  expect(await res.json()).toMatchObject({ code: 3001 });
});

// Undecided (notes/vikunja-api.md, section 7): the spec allows it, but the title
// is invisible. This pins today's behaviour, so any change turns it red.
test("a task whose title is only spaces is accepted (undecided)", async ({
  api,
  vikunja,
}) => {
  const { id } = await vikunja.inboxProject();
  const res = await api.put(`/api/v1/projects/${id}/tasks`, {
    data: { title: "   " },
  });
  expect(res.status(), "creating a task titled with 3 spaces").toBe(201);
  expect(await res.json(), "the title is stored as sent").toMatchObject({
    title: "   ",
  });
});

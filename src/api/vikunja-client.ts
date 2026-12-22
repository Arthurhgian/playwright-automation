import { expect, type APIRequestContext } from "@playwright/test";

export interface Project {
  id: number;
  title: string;
}

/** The body for creating a task (PUT /api/v1/projects/<id>/tasks). */
export interface NewTask {
  title: string;
  description?: string;
}

export interface Task {
  id: number;
  title: string;
  done: boolean;
  done_at: string;
  description: string;
  priority: number;
}

/**
 * The Vikunja API as the test's signed-in user. Methods are named for what a
 * test needs and check their own status, so failed setup stops at that call
 * with a message. A test about the response itself (a 400, a 412) uses the raw
 * `api` context instead.
 *
 * The `as` casts only tell the compiler the shape; nothing checks it at runtime.
 */
export class VikunjaClient {
  constructor(private readonly api: APIRequestContext) {}

  /** The user's Inbox project. A new user always has one (notes/vikunja-api.md, section 2). */
  async inboxProject(): Promise<Project> {
    const res = await this.api.get("/api/v1/projects");
    expect(res.status(), "listing the user's projects").toBe(200);
    const projects = (await res.json()) as Project[];
    // id > 0 skips pseudo-projects such as Favorites, whose id is negative.
    const inbox = projects.find((p) => p.id > 0 && p.title === "Inbox");
    if (!inbox) {
      throw new Error(
        "a new user has an Inbox (notes/vikunja-api.md, section 2)",
      );
    }
    return inbox;
  }

  async createTask(projectId: number, task: NewTask): Promise<Task> {
    const res = await this.api.put(`/api/v1/projects/${projectId}/tasks`, {
      data: task,
    });
    expect(res.status(), "creating a task over the API").toBe(201);
    return (await res.json()) as Task;
  }

  async getTask(id: number): Promise<Task> {
    const res = await this.api.get(`/api/v1/tasks/${id}`);
    expect(res.status(), `reading task ${id} over the API`).toBe(200);
    return (await res.json()) as Task;
  }

  /** Every task the user has, done or not, across projects (the first page only). */
  async tasks(): Promise<Task[]> {
    const res = await this.api.get("/api/v1/tasks");
    expect(res.status(), "listing the user's tasks").toBe(200);
    return (await res.json()) as Task[];
  }
}

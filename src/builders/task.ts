import { randomUUID } from "node:crypto";
import type { NewTask } from "@api/vikunja-client";

/**
 * A task body with defaults, so a test passes only what it's about. It sends
 * nothing: hand it to the client, or type its title into the UI.
 */
export function aTask(overrides: Partial<NewTask> = {}): NewTask {
  return {
    title: `qa task ${randomUUID().slice(0, 8)}`,
    ...overrides,
  };
}

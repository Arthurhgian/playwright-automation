import { expect, type Locator, type Page } from "@playwright/test";

/**
 * The signed-in user's Inbox, in its default List view.
 *
 * Methods do what a user does and wait only for the page's own readiness. What a
 * test expects to happen is asserted in the test.
 */
export class InboxPage {
  private readonly newTask: Locator;

  constructor(private readonly page: Page) {
    this.newTask = page.getByRole("textbox", { name: "Add a task…" });
  }

  /**
   * Goes to Overview, then to the Inbox through the sidebar, because the Inbox's
   * URL holds ids that differ for every user. Waits for the header, not the URL:
   * the URL changes while Overview, with its own "Add a task…" field, is still on
   * screen (notes/vikunja-api.md, section 5).
   */
  async open(): Promise<void> {
    await this.page.goto("/");
    await this.page
      .getByRole("navigation", { name: "Projects" })
      .getByRole("link", { name: "Inbox", exact: true })
      .click();
    await expect(
      this.page
        .getByRole("banner", { name: "main navigation" })
        .getByText("Inbox", { exact: true }),
    ).toBeVisible();
  }

  async addTask(title: string): Promise<void> {
    await this.newTask.fill(title);
    await this.newTask.press("Enter");
  }

  /** The task's title link in the list. `exact`, so one title can't match another. */
  task(title: string): Locator {
    return this.page
      .getByRole("main")
      .getByRole("link", { name: title, exact: true });
  }

  /** The task's real checkbox, for asserting its state. */
  doneCheckbox(title: string): Locator {
    return this.page.getByRole("checkbox", { name: `Mark '${title}' as done` });
  }

  /**
   * Ticks the task the way a user does. The real input is visually hidden
   * (is-sr-only), so no pointer can land on it, but the label drawn around it can.
   */
  async complete(title: string): Promise<void> {
    await this.page
      .locator("label")
      .filter({ has: this.doneCheckbox(title) })
      .click();
  }
}

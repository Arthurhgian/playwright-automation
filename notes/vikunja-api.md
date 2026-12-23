# Vikunja API: authentication, projects, and what a saved sign-in holds

Recorded 2026-11-18 to 2026-12-22 against the local SUT (`vikunja/vikunja:2.6.0`, `localhost:3456`).
Each claim is tagged with its source:

- **doc**: <https://vikunja.io/docs/api-documentation/>
- **spec**: the instance's own OpenAPI file, `GET /api/v1/docs.json`
- **observed**: a request made against the SUT (curl, or a throwaway Playwright probe
  outside the suite) with a disposable `qa_probe…` user

The doc page only covers authentication. Everything about projects and registration
comes from the spec and from observed requests.

## 1. Authenticating a request as a user

Every authenticated request sends `Authorization: Bearer <token>` (doc). The spec calls
this `JWTKeyAuth` and requires it on `/projects` and `/user`. The token alone decides
which user the request acts as.

There are two ways to get a token (doc):

| Way | How | Notes |
|---|---|---|
| API token | Create one under Settings > API Tokens in the web UI | The doc recommends this. It's the only way on Vikunja Cloud. |
| Password login | `POST /api/v1/login` with `{username, password}` | Self-hosted only. Returns `{"token": "<JWT>"}`. |

Observed with a token from `/login`:

| Request | Result |
|---|---|
| `GET /projects`, no header | **401**, `code 11`, "missing, malformed, expired or otherwise invalid token provided" |
| `GET /projects`, `Bearer <JWT>` | **200**, that user's projects |

### What `/login` actually returns (observed)

- **Body:** `{"token": "<JWT>"}`. The JWT claims are `id`, `username`, `exp`, `sid`
  (session id), `jti`, `type`, `is_admin`. **TTL is 600 s (10 min).**
- **Cookies:** two `Set-Cookie: vikunja_refresh_token=…` headers with the same value, one
  per API version:
  - `Path=/api/v1/user/token/refresh` and `Path=/api/v2/user/token/refresh`
  - `HttpOnly; SameSite=Lax; Max-Age=259200` (3 days)

### Refreshing the JWT (spec + observed)

`POST /api/v1/user/token/refresh` "exchanges the refresh token cookie for a new
short-lived JWT" (spec). Observed behaviour:

| Call | Result |
|---|---|
| With the cookie from `/login` | **200**, new JWT, **and a new cookie** (the token rotates) |
| Same original cookie again | **401**, `code 16002`, "Invalid or expired refresh token." |
| With the rotated cookie | **200**. Replaying the old cookie did not revoke the newer one. |
| No cookie | **401**, "No refresh token provided." |

So a refresh cookie works once. Its responses carry `X-Ratelimit-Limit: 60`.

## 2. Creating a project

`PUT /api/v1/projects` (PUT, not POST) with a Bearer token (spec). `parent_project_id` is
optional, and setting it needs write access to that parent.

| Body | Result (observed) |
|---|---|
| `{}` | **412**, `code 2002`, `invalid_fields: ["title: non zero value required"]` |
| `{"title": "probe"}` | **201 Created** (not 200) with the project, which has List/Gantt/Table/Kanban views |

`title` is the only required field.

### A freshly registered user already has projects (observed)

Straight after `POST /register`, `GET /projects` returns two entries:

| Entry | id | What it is |
|---|---|---|
| `Inbox` | positive (a real row) | A real project the user owns, created at registration, with all four views |
| `My Open Tasks` | **negative** (e.g. `-50`) | A saved filter shown as a pseudo-project, not a real project |

A spec can't assume a new user has zero projects. Count `id > 0`, or allow for both
entries.

## 3. What the frontend keeps after a UI sign-in

From the served bundle, `/assets/*.js` (the token helpers):

- The JWT is kept in memory and written to **`localStorage["token"]`** only when the login
  is persisted. Password and OpenID logins call it with `persist = true`. Link-share logins
  call it with `false`, so their token lives in memory only.
- On logout the frontend removes `token` (and `desktopOAuthRefreshToken`) from
  `localStorage`.
- Nothing session-related goes into `sessionStorage`, and the frontend never sets the
  refresh cookie itself (the API sets it, HttpOnly).
- The frontend calls `user/token/refresh` on every page load, then again before `exp`.

Observed with a Playwright probe (`context.storageState()` after a UI sign-in):

- **cookies:** the two `vikunja_refresh_token` cookies (HttpOnly, both paths, 3 days)
- **localStorage** (`http://localhost:3456`): `token`, plus UI preferences
  (`API_URL`, `menuActiveDesktopPreference`, `navigation-child-projects-open`,
  `hideAddToHomeScreenMessage`)

## 4. Replaying a saved state (observed)

One saved file, loaded into new contexts:

| Case | Signed in? | Refresh calls on load |
|---|---|---|
| UI state, 1st load | yes | `[200]`, which spends the saved cookie |
| Same file, 2nd and 3rd load (JWT still < 10 min old) | yes | `[401 ×4]`, kept alive by the still-valid JWT |
| Built from API login: `request.storageState()` + `localStorage.token` set by hand | yes | `[200]` |
| `localStorage.token` only, no cookie (JWT fresh) | yes | `[401 ×4]` |
| Refresh cookie only, no `localStorage.token` | **no**, redirected to `/login` | none, the frontend doesn't even try |
| Spent cookie, **JWT expired** (t+630 s) | **no**, `/login` | `[401 ×8]` |
| Unused cookie, **JWT expired** (t+630 s) | yes | `[200, 200]` |

### What follows for replacing the UI sign-in

1. **What gets replayed is the JWT in `localStorage["token"]`.** The refresh cookie only
   renews it, and without the `localStorage` entry the frontend treats you as signed out.
2. **`storageState` captures both:** cookies (HttpOnly included) and `localStorage`. It
   doesn't capture `sessionStorage`, but Vikunja doesn't use it for the session.
3. **A saved file is reusable for about 10 minutes, then single-use.** Any number of
   contexts can load it while its JWT is valid. After that, a context gets in only if the
   file's refresh cookie is still unused, and the first page load always spends it. A
   setup project that writes one file and shares it across a run that lasts more than
   10 minutes will send later tests to `/login`.
4. **The UI isn't needed to produce the state.** `POST /api/v1/login` through
   `APIRequestContext`, then `request.storageState()` for the cookie plus an `origins`
   entry with `{ name: "token", value: <JWT> }`, signs the browser in. Minting this per
   test (or per worker) avoids sharing a refresh cookie.
5. **Loads with a spent cookie are noisy:** 4 failed refresh calls per load, 8 once the
   JWT has expired. Expect them in traces, and don't write network assertions that forbid
   401s.

### Sharing one user across tests (observed 2026-11-21)

A probe signed one user in once over the API, then loaded six test-like contexts in a
row.

| How the session is handed on | Refresh calls per load | JWT after the load | Lasts |
|---|---|---|---|
| **Static:** every context loads the same saved state | `[401 ×4]` | not renewed | 10 min after the login |
| **Chained:** each context saves its state for the next | `[200]` | renewed to 600 s | while tests keep loading pages (the cookie lasts 3 days) |

- **Logout** sends `POST /api/v1/user/logout`. It revokes that session's refresh cookie
  (the next refresh gets 401), but the session's JWT keeps working until it expires. A
  second session for the same user is unaffected. With a shared session, later tests
  keep passing for up to 10 min after a logout, then fail.
- **Two logins for the same user don't interfere:** each gets its own session.
- **In a fixture:** overriding Playwright's `storageState` with something that uses
  `request` fails with `Invalid URL`, because `request` gets its `baseURL` from the
  context options, and `storageState` is one of them. Overriding `context` and calling
  `context.setStorageState(…)` works (Playwright 1.63).
- **The suite's fixture** (`src/fixtures/session.ts`, checked 2026-11-30): without the
  `token` entry the page goes to `/login` and makes no authenticated call; without the
  cookie the test still passes on the fresh JWT, with 4 failed refreshes per page load.
- **Not covered yet:** no spec runs past the JWT's 10 minutes, so nothing in the suite
  checks that the fixture's refresh cookie renews the session.

Rate limits, including what a page load costs, are in section 6.

## 5. Adding a task to the Inbox through the UI (observed)

From a Playwright probe and a manual `codegen` session.

### Getting there

- Signing in lands on `/` (Overview), not the Inbox. Overview has its own "Add a task…"
  field, so a task typed there proves nothing about the Inbox.
- The Inbox is reached from the sidebar: navigation "Projects" → link "Inbox". The URL
  becomes `/projects/<projectId>/<viewId>`, where the view is List. Both ids are
  different for every user, so a spec clicks its way there instead of calling `goto` with
  a hardcoded id.
- The route changes on the client, and the URL changes while Overview, with its own
  field, is still on screen (5 out of 5 runs). Wait for the header to name `Inbox`
  before typing, or `fill()` can land in Overview's field.

### Saving

Enter in "Add a task…" sends `POST /api/v2/projects/<projectId>/tasks/bulk` and gets back
**201** with `{"tasks": [ … ]}`.

### Quick-add magic rewrites the title

| Typed (plus a unique suffix) | Stored title | What else happened |
|---|---|---|
| `plain` | `plain` | nothing |
| `call bob tomorrow` | `call bob ` (double space before the suffix) | due date set to tomorrow |
| `review *urgent` | `review` | label `urgent` created and shown on the task |
| `ship !3` | `ship` | priority 3, shown as "High" |
| `move +Inbox` | `move` | project set to Inbox |
| `ends with friday` | `ends with ` (double space) | due date set to Friday |
| `hex a1dec3f9`, `hex 3feb9c21` | unchanged | hex containing `dec` / `feb` isn't read as a month |

Keep test titles plain. An exact-match assertion on the title also checks that nothing
was parsed out of it.

### Where the title shows up

Only in `<main>`'s task list, under two accessible names: the link `<title>` and the
checkbox `Mark '<title>' as done`. No toast appears: the DOM was watched for 5 s after
saving. A link locator scoped to `main` with `exact: true` matches exactly one element.

### Completing a task (observed 2026-12-03)

- **Setup over the API:** `PUT /api/v1/projects/<projectId>/tasks` with `{"title": …}`
  returns **201** with the task, including its `id`. `GET /api/v1/tasks/<id>` returns 200
  with `done`, and 404 for an id that doesn't exist.
- **Ticking the box** sends `POST /api/v1/tasks/<id>` (POST updates, PUT creates) with the
  whole task and `"done": true`, and gets back 200. The server sets `done_at` itself.
- **The checkbox is visually hidden:** the `<input>` named `Mark '<title>' as done` is
  `is-sr-only` (0.125 × 0.125 px) under an SVG icon. `check()` times out with "element is
  outside of the viewport". Clicking the `<label>` around it works, as it does for a user.
- **The page's state isn't proof of a save:** with the POST answered 200 by `page.route`
  and never sent, `toBeChecked()` passed and the API read-back failed (`done` stayed
  `false`).

## 6. Rate limits (observed 2026-11-20)

From the `X-Ratelimit-*` response headers and the SUT's access log
(`docker compose -f sut/docker-compose.yml logs vikunja`).

| Endpoint | Limit per 60 s per IP |
|---|---|
| `POST /login`, `POST /register`, `GET /ws` | **10, one shared budget** (Vikunja's default, `ratelimit.noauthlimit`) |
| `POST /user/token/refresh` | 60, its own budget |
| `GET /info`, authenticated calls | no rate-limit header |

- **Every signed-in page load opens `/ws`** (the WebSocket), so reloads and new contexts
  spend the budget too, not just sign-ins.
- **One pass of the suite made 11 of these calls on 2026-11-20:** `first` 1,
  `login-success` 3, `register` 3 (the form signs in after registering), `add-task` 4
  (its reload opens a second `/ws`). With the default limit, one of them got a 429.
- **With `complete-task`, one pass makes 14 (2026-12-14):** login 5, register 4, ws 5, no
  429. That's the first increase since the trade at the end of this section was recorded.
- **With the API tests in `tests/api`, one pass makes 20 (2026-12-21):** login 8,
  register 7, ws 5. An API test opens no page, so it costs 2 calls, not 3 or more.
- **With `idempotency.spec.ts`, one pass makes 26 (2026-12-22):** login 11, register 10,
  ws 5. More than half the 50-call trigger is now used.
- **With `lost-update.spec.ts`, one pass makes 28 (2026-12-22):** login 12, register 11, ws 5.
- **The SUT raises the limit to 100** with `VIKUNJA_RATELIMIT_NOAUTHLIMIT` in
  `sut/docker-compose.yml`. Checked: `X-Ratelimit-Limit: 100`, and a parallel run made the
  same 11 calls with no 429.
- **`page.routeWebSocket("**/api/v1/ws", () => {})`** keeps `/ws` off the server (0 hits
  across 6 signed-in loads), and the page stays signed in. Not used in the suite, because
  it would leave live updates untested.

### A deliberate divergence from production config (decided 2026-11-30)

The raised limit and the per-test users are one trade, not two changes. PR #2 raised the
SUT's ceiling instead of reducing the suite's calls, and PR #3 kept them at 11, because an
API login spends the same budget as a form login. Giving every signed-in test its own user
(section 4) is affordable only because this SUT allows 100.

- **It grows with the suite.** Each signed-in spec adds at least 3 limited calls: its
  `/register`, its `/login`, and one `/ws` per page load. CI retries repeat them.
- **It hides what production would do.** Against the default of 10, today's suite already
  gets a 429, and the one observed failed nothing because it hit a `/ws`. A green run here
  says nothing about running against a server with production limits.
- **Count it, don't assume it.** After a full pass, count the limited calls in the SUT's
  log (`logs --since`, then `grep -oE 'uri=/api/v1/(login|register|ws) '`). The limit is
  per 60 s, so while a pass fits in a minute it must stay under 100.
- **At 50 calls per pass, cut calls instead of raising the ceiling again:** one user per
  worker (section 4, chained handover), or blocking `/ws` in specs that don't test live
  updates.

## 7. Creating a task over the API (observed 2026-12-17)

`PUT /api/v1/projects/<id>/tasks` with a Bearer token. A valid body gets **201** with
the task (`VikunjaClient.createTask()`). What it rejects:

| Body / target | Result (observed) |
|---|---|
| `{}` | **400**, `code 4001`, "You must provide at least a task title." |
| `{"title": ""}` | **400**, `code 4001`, the same message |
| `{"title": "   "}` (spaces only) | **201 Created**: stored with the title `"   "` |
| `{"title": "x"}` to project `999999` | **404**, `code 3001`, "This project does not exist." |

- **Not the same as projects.** An empty project title gets 412 with code 2002
  (section 2); an empty task title gets 400 with code 4001. A test asserts each
  endpoint's own status, never a shared "validation error" one.
- **Not all in the spec.** The instance's OpenAPI file (`GET /api/v1/docs.json`) lists
  201, 400, 403 and 500 for this endpoint, but an unknown project gets 404.
- **Open question: spaces-only titles.** The spec gives `title` a `minLength` of 1,
  which `"   "` meets, so the server follows its own spec. But the title is what a
  user sees, and this one is invisible. Defect or by design is not decided:
  `tests/api/create-task.spec.ts` pins today's 201, so any change turns it red.

## 8. Repeating a request (observed 2026-12-21)

Each request sent twice in a row by the same user, then the state read back with
`GET /tasks`, which lists all of the user's tasks, done or not. A project's List view
(`GET /projects/<id>/views/<id>/tasks`) hides done tasks: its filter is `done = false`.

| Sent twice | Responses | State afterwards |
|---|---|---|
| `PUT /projects/<id>/tasks` `{"title": "same"}`, with `Idempotency-Key: abc` | 201, 201 | **two tasks** titled "same" (`#1`, `#2`) |
| `DELETE /tasks/<id>` | 200, then 404 | the task is gone, as after one call |
| `POST /tasks/<id>` `{"title": "same", "done": true}` | 200, 200 | the same task, unchanged by the second call |

- **Creating isn't idempotent, although it uses PUT.** RFC 9110 defines PUT as
  idempotent, and Vikunja ignores the `Idempotency-Key` header. A client or proxy that
  retries a PUT after a timeout, trusting the RFC, can create a duplicate task.
- **Deleting and updating are idempotent in state.** The second DELETE's 404 is a
  different response, not a different state. Repeating an update writes the same values.
- **A repeated update still writes.** With 1.6 s between the two calls, `updated` moved
  and `done_at` stayed. Compare what the update set, never `updated`.
- **An update replaces the whole task.** A body with only `title` and `done` reset
  `description` to "" and `priority` to 0. A client must send every field it wants to keep.

## 9. Two clients updating the same task (observed 2026-12-22)

One task read twice by the same user (copy A, then copy B), then written in that
order: A changes the description, B changes the priority from its now-stale copy. Both
send the whole task (section 8).

| Step | Result (observed) |
|---|---|
| `GET /tasks/<id>` | no `ETag` or `Last-Modified` header |
| A writes `description: "from A"` | **200** |
| B writes `priority: 4` from its stale copy | **200** |
| Stored afterwards | `description: ""`, `priority: 4`: **A's change is lost** |
| B writes again with `If-Match: "stale"` | **200**: the header is ignored |

- **Last writer wins.** There's no version check, so a stale copy overwrites newer
  changes without an error. Two people sharing a project, or one person in two tabs,
  can silently undo each other's edits.
- **Nothing to build a check on.** Reads carry no version header, and the stale
  `updated` value that B sent back was accepted without comparison.

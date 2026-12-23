# Job board starter

A small job board for an insiderOne work sample. It is made up: the jobs and
companies are not real.

## Run it

You need Node 20 or newer. There are no packages to install.

```
npm start      # then open http://localhost:3000
npm test       # runs the tests in test/
```

## What is here

- `server.js`: the web server. Serves the page plus `/api/jobs` and `/api/saved`.
- `lib/jobs.js`: reading and searching the jobs. Pure functions.
- `lib/saved.js`: reading, validating, and updating saved job IDs in a JSON file.
- `jobs.json`: the jobs catalog.
- `saved.json`: created automatically on first save to persist saved job IDs across reloads/restarts (ignored by git).
- `public/`: the page (`index.html`) and its client script (`app.js`).
- `test/`: unit and HTTP API tests using Node's built-in test runner.

## What was built

### Saved jobs feature

- **API endpoints (`server.js`):**
  - `GET /api/saved` returns the list of saved job objects.
  - `POST /api/saved` with `{ "jobId": "..." }` validates the body and job ID, saves the job (keeping a single copy if saved twice), and returns `400` or `404` JSON errors for malformed requests or unknown job IDs.
  - `DELETE /api/saved/:jobId` removes a saved job and returns `404` if the job ID is unknown or not currently saved.
- **Persistence (`lib/saved.js`):** Reads and writes saved job IDs in `saved.json`, treating a missing file as empty and serializing concurrent updates per file path.
- **Frontend (`public/index.html`, `public/app.js`):** Adds a `Save` button on each job (marked `Saved` while saved), a `Saved jobs` section on the same page with `Remove` buttons, inline error messages, and persistence across page reloads.
- **Tests (`test/saved.test.js`, `test/api.test.js`):** Covers persistence helpers, duplicate handling, unknown/malformed IDs, concurrent saves, static asset serving, and restart persistence via `node --test`.

### One decision and why

`saved.json` stores an ordered array of job IDs (for example `["j1", "j4"]`) and resolves full job objects against `jobs.json` on read instead of copying full job records. That keeps `jobs.json` as the single source of truth so stipend or title updates never go stale in saved items, and safely skips any ID removed from the catalog. File updates are queued per path and written via a temporary file rename so rapid back-to-back saves do not race.

### What I would do next

- Add per-student sessions (cookie or login) backed by SQLite or Postgres so different students do not share one `saved.json` list.
- Allow clicking `Saved` on the main job row to toggle/unsave directly, and add browser end-to-end tests alongside the Node unit and HTTP tests.

### Tools used

An AI coding assistant was used to help implement `lib/saved.js`, the `/api/saved` routes in `server.js`, the UI changes in `public/`, the tests in `test/`, and these README notes. All changes were reviewed, refined for race-condition and input-validation edge cases, and verified with `npm test`.

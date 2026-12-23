import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadJobs } from "../lib/jobs.js";
import { listSavedJobs, loadSavedIds, removeSavedJob, saveJob } from "../lib/saved.js";

// Isolate each test in its own temp directory so the workspace saved.json is never modified.
async function withTempSavedPath(fn) {
  const dir = await mkdtemp(join(tmpdir(), "job-board-saved-"));
  const savedPath = join(dir, "saved.json");
  try {
    await fn(savedPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("loadSavedIds returns an empty list when file does not exist", async () => {
  await withTempSavedPath(async (savedPath) => {
    const ids = await loadSavedIds(savedPath);
    assert.deepEqual(ids, []);
  });
});

test("saveJob persists jobs and keeps only one copy on duplicate saves", async () => {
  const jobs = await loadJobs();
  await withTempSavedPath(async (savedPath) => {
    const first = await saveJob(jobs, "j2", savedPath);
    assert.equal(first.ok, true);
    assert.equal(first.alreadySaved, false);
    assert.equal(first.job.id, "j2");

    const duplicate = await saveJob(jobs, "j2", savedPath);
    assert.equal(duplicate.ok, true);
    assert.equal(duplicate.alreadySaved, true);

    const saved = await listSavedJobs(jobs, savedPath);
    assert.deepEqual(saved.map((j) => j.id), ["j2"]);
  });
});

test("saveJob rejects blank or unknown job ids without touching saved file", async () => {
  const jobs = await loadJobs();
  await withTempSavedPath(async (savedPath) => {
    const blank = await saveJob(jobs, "   ", savedPath);
    assert.equal(blank.ok, false);
    assert.equal(blank.code, "INVALID_ID");

    const missing = await saveJob(jobs, "unknown-id", savedPath);
    assert.equal(missing.ok, false);
    assert.equal(missing.code, "UNKNOWN_JOB");

    assert.deepEqual(await loadSavedIds(savedPath), []);
  });
});

test("removeSavedJob deletes a saved job and reports unknown or unsaved ids", async () => {
  const jobs = await loadJobs();
  await withTempSavedPath(async (savedPath) => {
    await saveJob(jobs, "j1", savedPath);
    await saveJob(jobs, "j3", savedPath);

    const removed = await removeSavedJob(jobs, "j1", savedPath);
    assert.equal(removed.ok, true);
    assert.deepEqual((await listSavedJobs(jobs, savedPath)).map((j) => j.id), ["j3"]);

    const notSaved = await removeSavedJob(jobs, "j1", savedPath);
    assert.equal(notSaved.ok, false);
    assert.equal(notSaved.code, "NOT_SAVED");

    const unknown = await removeSavedJob(jobs, "j999", savedPath);
    assert.equal(unknown.ok, false);
    assert.equal(unknown.code, "UNKNOWN_JOB");
  });
});

test("concurrent saveJob calls do not lose updates", async () => {
  const jobs = await loadJobs();
  await withTempSavedPath(async (savedPath) => {
    await Promise.all([
      saveJob(jobs, "j1", savedPath),
      saveJob(jobs, "j2", savedPath),
      saveJob(jobs, "j3", savedPath),
    ]);
    const ids = await loadSavedIds(savedPath);
    assert.deepEqual(ids, ["j1", "j2", "j3"]);
  });
});

test("listSavedJobs ignores stale ids and deduplicates entries from file", async () => {
  const jobs = await loadJobs();
  await withTempSavedPath(async (savedPath) => {
    await writeFile(savedPath, JSON.stringify(["j2", "stale-id", "j2", "j5"]), "utf8");
    const saved = await listSavedJobs(jobs, savedPath);
    assert.deepEqual(saved.map((j) => j.id), ["j2", "j5"]);
  });
});

// Reading and updating saved job IDs in a JSON file.
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findJob } from "./jobs.js";

const DEFAULT_SAVED_PATH = new URL("../saved.json", import.meta.url);
const writeQueues = new Map();

function resolvePath(target) {
  return target instanceof URL ? fileURLToPath(target) : String(target);
}

// Serialize updates per file path so rapid save/remove requests don't overwrite each other.
function enqueue(filePath, task) {
  const previous = writeQueues.get(filePath) ?? Promise.resolve();
  const next = previous.then(task, task);
  const cleanup = next.finally(() => {
    if (writeQueues.get(filePath) === cleanup) {
      writeQueues.delete(filePath);
    }
  });
  writeQueues.set(filePath, cleanup);
  return next;
}

async function writeSavedIds(filePath, ids) {
  await mkdir(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  try {
    await writeFile(tempPath, `${JSON.stringify(ids, null, 2)}\n`, "utf8");
    await rename(tempPath, filePath);
  } catch (err) {
    await rm(tempPath, { force: true }).catch(() => {});
    throw err;
  }
}

export async function loadSavedIds(savedPath = DEFAULT_SAVED_PATH) {
  const filePath = resolvePath(savedPath);
  try {
    const raw = await readFile(filePath, "utf8");
    if (!raw.trim()) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      throw new Error("Saved jobs file must contain a JSON array");
    }
    const unique = [];
    for (const item of parsed) {
      if (typeof item === "string" && item.trim() && !unique.includes(item)) {
        unique.push(item);
      }
    }
    return unique;
  } catch (err) {
    if (err?.code === "ENOENT") return [];
    throw err;
  }
}

export async function listSavedJobs(jobs, savedPath = DEFAULT_SAVED_PATH) {
  const ids = await loadSavedIds(savedPath);
  return ids.map((id) => findJob(jobs, id)).filter(Boolean);
}

export async function saveJob(jobs, jobId, savedPath = DEFAULT_SAVED_PATH) {
  if (typeof jobId !== "string" || jobId.trim() === "") {
    return { ok: false, code: "INVALID_ID", message: "jobId is required" };
  }
  const job = findJob(jobs, jobId);
  if (!job) {
    return { ok: false, code: "UNKNOWN_JOB", message: `Unknown job id: ${jobId}` };
  }

  const filePath = resolvePath(savedPath);
  return enqueue(filePath, async () => {
    const ids = await loadSavedIds(filePath);
    if (ids.includes(jobId)) {
      return { ok: true, alreadySaved: true, job, savedIds: ids };
    }
    const nextIds = [...ids, jobId];
    await writeSavedIds(filePath, nextIds);
    return { ok: true, alreadySaved: false, job, savedIds: nextIds };
  });
}

export async function removeSavedJob(jobs, jobId, savedPath = DEFAULT_SAVED_PATH) {
  if (typeof jobId !== "string" || jobId.trim() === "") {
    return { ok: false, code: "INVALID_ID", message: "jobId is required" };
  }
  const job = findJob(jobs, jobId);
  if (!job) {
    return { ok: false, code: "UNKNOWN_JOB", message: `Unknown job id: ${jobId}` };
  }

  const filePath = resolvePath(savedPath);
  return enqueue(filePath, async () => {
    const ids = await loadSavedIds(filePath);
    if (!ids.includes(jobId)) {
      return { ok: false, code: "NOT_SAVED", message: `Job is not saved: ${jobId}` };
    }
    const nextIds = ids.filter((id) => id !== jobId);
    await writeSavedIds(filePath, nextIds);
    return { ok: true, job, savedIds: nextIds };
  });
}

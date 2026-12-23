// A small job board: a JSON API and one page. Run with `npm start`.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { loadJobs, searchJobs } from "./lib/jobs.js";
import { listSavedJobs, removeSavedJob, saveJob } from "./lib/saved.js";

const PORT = Number(process.env.PORT ?? 3000);
const DEFAULT_JOBS_PATH = new URL("./jobs.json", import.meta.url);
const DEFAULT_SAVED_PATH = process.env.SAVED_FILE ?? new URL("./saved.json", import.meta.url);
const MAX_BODY_BYTES = 64 * 1024;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

// Buffer and validate JSON payloads with explicit 400/413 status codes.
async function readJsonBody(req) {
  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new RequestError(413, "Request body too large");
    }
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    throw new RequestError(400, "Request body is required");
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new RequestError(400, "Invalid JSON body");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new RequestError(400, "Request body must be a JSON object");
  }
  return parsed;
}

// Paths default to the local JSON files and can be overridden in tests.
export function createApp({ jobsPath = DEFAULT_JOBS_PATH, savedPath = DEFAULT_SAVED_PATH } = {}) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (req.method === "GET" && url.pathname === "/api/jobs") {
        const jobs = await loadJobs(jobsPath);
        return sendJson(res, 200, searchJobs(jobs, url.searchParams.get("q")));
      }
      if (req.method === "GET" && url.pathname === "/api/saved") {
        const jobs = await loadJobs(jobsPath);
        return sendJson(res, 200, await listSavedJobs(jobs, savedPath));
      }
      if (req.method === "POST" && url.pathname === "/api/saved") {
        const body = await readJsonBody(req);
        const jobs = await loadJobs(jobsPath);
        const result = await saveJob(jobs, body.jobId, savedPath);
        if (!result.ok) {
          const status = result.code === "INVALID_ID" ? 400 : 404;
          return sendJson(res, status, { error: result.message });
        }
        // Return 201 on first save and 200 if the job was already saved.
        return sendJson(res, result.alreadySaved ? 200 : 201, result.job);
      }
      if (req.method === "DELETE" && url.pathname.startsWith("/api/saved/")) {
        const rawId = url.pathname.slice("/api/saved/".length);
        // Reject nested paths (e.g. /api/saved/a/b) and malformed percent encoding.
        if (rawId.includes("/")) {
          return sendJson(res, 404, { error: "Not found" });
        }
        let jobId;
        try {
          jobId = decodeURIComponent(rawId);
        } catch {
          throw new RequestError(400, "Invalid job id");
        }
        const jobs = await loadJobs(jobsPath);
        const result = await removeSavedJob(jobs, jobId, savedPath);
        if (!result.ok) {
          const status = result.code === "INVALID_ID" ? 400 : 404;
          return sendJson(res, status, { error: result.message });
        }
        return sendJson(res, 200, { removed: result.job.id });
      }
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/app.js")) {
        const file = url.pathname === "/" ? "index.html" : "app.js";
        const type = file.endsWith(".html") ? "text/html" : "text/javascript";
        const body = await readFile(new URL(`./public/${file}`, import.meta.url));
        res.writeHead(200, { "content-type": `${type}; charset=utf-8` });
        return res.end(body);
      }
      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      if (err instanceof RequestError) {
        return sendJson(res, err.status, { error: err.message });
      }
      console.error(err);
      sendJson(res, 500, { error: "Something went wrong" });
    }
  });
}

// Started directly (npm start), not imported by a test.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createApp().listen(PORT, () => console.log(`Job board on http://localhost:${PORT}`));
}

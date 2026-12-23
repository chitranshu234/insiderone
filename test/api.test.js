import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createApp } from "../server.js";

// Bind port 0 so tests run without colliding on the default port 3000.
async function withServer(savedPath, fn) {
  const server = createApp({ savedPath });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function withTempDir(fn) {
  const dir = await mkdtemp(join(tmpdir(), "job-board-api-"));
  try {
    await fn(join(dir, "saved.json"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("GET /api/jobs lists and filters jobs", async () => {
  await withTempDir(async (savedPath) => {
    await withServer(savedPath, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/jobs?q=remote`);
      assert.equal(res.status, 200);
      const jobs = await res.json();
      assert.deepEqual(jobs.map((j) => j.id), ["j1", "j3", "j6", "j8"]);
    });
  });
});

test("POST, GET, and DELETE /api/saved manage saved jobs and deduplicate repeats", async () => {
  await withTempDir(async (savedPath) => {
    await withServer(savedPath, async (baseUrl) => {
      const emptyRes = await fetch(`${baseUrl}/api/saved`);
      assert.equal(emptyRes.status, 200);
      assert.deepEqual(await emptyRes.json(), []);

      const saveRes = await fetch(`${baseUrl}/api/saved`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId: "j1" }),
      });
      assert.equal(saveRes.status, 201);
      const savedJob = await saveRes.json();
      assert.equal(savedJob.id, "j1");

      // Saving the same job again keeps only one copy.
      const dupRes = await fetch(`${baseUrl}/api/saved`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId: "j1" }),
      });
      assert.equal(dupRes.status, 200);

      await fetch(`${baseUrl}/api/saved`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId: "j4" }),
      });

      const listRes = await fetch(`${baseUrl}/api/saved`);
      const list = await listRes.json();
      assert.deepEqual(list.map((j) => j.id), ["j1", "j4"]);

      const delRes = await fetch(`${baseUrl}/api/saved/j1`, { method: "DELETE" });
      assert.equal(delRes.status, 200);
      assert.deepEqual(await delRes.json(), { removed: "j1" });

      const afterDelRes = await fetch(`${baseUrl}/api/saved`);
      assert.deepEqual((await afterDelRes.json()).map((j) => j.id), ["j4"]);
    });
  });
});

test("API returns clear errors for unknown ids, missing ids, and invalid JSON", async () => {
  await withTempDir(async (savedPath) => {
    await withServer(savedPath, async (baseUrl) => {
      const unknownPost = await fetch(`${baseUrl}/api/saved`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId: "does-not-exist" }),
      });
      assert.equal(unknownPost.status, 404);
      const unknownBody = await unknownPost.json();
      assert.match(unknownBody.error, /unknown job/i);

      const missingId = await fetch(`${baseUrl}/api/saved`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      assert.equal(missingId.status, 400);
      assert.ok((await missingId.json()).error);

      const badJson = await fetch(`${baseUrl}/api/saved`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{not-json",
      });
      assert.equal(badJson.status, 400);
      assert.ok((await badJson.json()).error);

      const unknownDelete = await fetch(`${baseUrl}/api/saved/nope`, { method: "DELETE" });
      assert.equal(unknownDelete.status, 404);
      assert.ok((await unknownDelete.json()).error);

      const notSavedDelete = await fetch(`${baseUrl}/api/saved/j2`, { method: "DELETE" });
      assert.equal(notSavedDelete.status, 404);
      assert.ok((await notSavedDelete.json()).error);

      const nonObjectBody = await fetch(`${baseUrl}/api/saved`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(["j1"]),
      });
      assert.equal(nonObjectBody.status, 400);

      const invalidEncoding = await fetch(`${baseUrl}/api/saved/%ZZ`, { method: "DELETE" });
      assert.equal(invalidEncoding.status, 400);
    });
  });
});

test("GET / and GET /app.js serve the frontend assets", async () => {
  await withTempDir(async (savedPath) => {
    await withServer(savedPath, async (baseUrl) => {
      const htmlRes = await fetch(`${baseUrl}/`);
      assert.equal(htmlRes.status, 200);
      assert.match(htmlRes.headers.get("content-type"), /text\/html/);
      const html = await htmlRes.text();
      assert.match(html, /id="jobs"/);
      assert.match(html, /id="saved-jobs"/);

      const jsRes = await fetch(`${baseUrl}/app.js`);
      assert.equal(jsRes.status, 200);
      assert.match(jsRes.headers.get("content-type"), /text\/javascript/);
    });
  });
});

test("saved jobs persist across server restarts using the JSON file", async () => {
  await withTempDir(async (savedPath) => {
    await withServer(savedPath, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/saved`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jobId: "j6" }),
      });
      assert.equal(res.status, 201);
    });

    await withServer(savedPath, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/saved`);
      assert.equal(res.status, 200);
      const list = await res.json();
      assert.deepEqual(list.map((j) => j.id), ["j6"]);
    });
  });
});

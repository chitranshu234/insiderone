// Client script for searching jobs and syncing saved items with /api/saved.
const jobsList = document.getElementById("jobs");
const jobsEmpty = document.getElementById("jobs-empty");
const savedList = document.getElementById("saved-jobs");
const savedEmpty = document.getElementById("saved-empty");
const savedCount = document.getElementById("saved-count");
const search = document.getElementById("search");
const statusBox = document.getElementById("status");

let currentJobs = [];
let savedJobs = [];
// Tracks the latest search request so out-of-order responses don't overwrite newer results.
let activeSearchSeq = 0;

function showError(message) {
  statusBox.textContent = message;
  statusBox.hidden = false;
}

function clearError() {
  statusBox.textContent = "";
  statusBox.hidden = true;
}

async function requestJson(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data;
}

function createJobRow(job, buttonLabel, { disabled = false, onClick }) {
  const li = document.createElement("li");
  li.dataset.jobId = job.id;

  const details = document.createElement("div");
  details.className = "job-details";

  const title = document.createElement("div");
  title.className = "job-title";
  // Render via textContent so job fields never inject raw HTML.
  title.textContent = job.title;

  const meta = document.createElement("div");
  meta.className = "job-meta";
  meta.textContent = `${job.company}, ${job.location} - Rs ${job.stipend.toLocaleString("en-IN")} a month`;

  details.append(title, meta);

  const button = document.createElement("button");
  button.type = "button";
  button.textContent = buttonLabel;
  button.disabled = disabled;
  button.addEventListener("click", async () => {
    // Disable during the request to avoid duplicate clicks while waiting on the server.
    button.disabled = true;
    try {
      clearError();
      await onClick();
    } catch (err) {
      showError(err.message || "Could not update saved jobs");
      button.disabled = false;
    }
  });

  li.append(details, button);
  return li;
}

function renderJobs() {
  const savedIds = new Set(savedJobs.map((job) => job.id));
  jobsList.innerHTML = "";
  jobsEmpty.hidden = currentJobs.length > 0;

  for (const job of currentJobs) {
    const isSaved = savedIds.has(job.id);
    const row = createJobRow(job, isSaved ? "Saved" : "Save", {
      disabled: isSaved,
      onClick: () => saveJob(job.id),
    });
    jobsList.append(row);
  }
}

function renderSaved() {
  savedList.innerHTML = "";
  savedCount.textContent = `(${savedJobs.length})`;
  savedEmpty.hidden = savedJobs.length > 0;

  for (const job of savedJobs) {
    const row = createJobRow(job, "Remove", {
      onClick: () => removeSavedJob(job.id),
    });
    savedList.append(row);
  }
}

async function loadJobs(query = "") {
  const seq = ++activeSearchSeq;
  const jobs = await requestJson(`/api/jobs?q=${encodeURIComponent(query)}`);
  if (seq !== activeSearchSeq) return;
  currentJobs = jobs;
  renderJobs();
}

async function loadSaved() {
  savedJobs = await requestJson("/api/saved");
  renderSaved();
  renderJobs();
}

async function saveJob(jobId) {
  await requestJson("/api/saved", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jobId }),
  });
  await loadSaved();
}

async function removeSavedJob(jobId) {
  await requestJson(`/api/saved/${encodeURIComponent(jobId)}`, {
    method: "DELETE",
  });
  await loadSaved();
}

search.addEventListener("input", () => {
  clearError();
  loadJobs(search.value).catch((err) => {
    showError(err.message || "Could not load jobs");
  });
});

// Fetch jobs and saved items together before first render to avoid flashing empty states.
async function init() {
  const seq = activeSearchSeq;
  const [jobs, saved] = await Promise.all([
    requestJson("/api/jobs?q="),
    requestJson("/api/saved"),
  ]);
  savedJobs = saved;
  if (seq === activeSearchSeq) {
    currentJobs = jobs;
  }
  renderSaved();
  renderJobs();
}

init().catch((err) => {
  showError(err.message || "Could not load job board");
});

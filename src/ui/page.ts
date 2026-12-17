export function renderWorkspaceHtml(): string {
  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>DeftlyForge — CAD Validation &amp; Engineering Workspace</title>
  <style>
    :root {
      --bg: #0f1115;
      --surface: #171a21;
      --surface-alt: #1f242e;
      --border: #2c3342;
      --text: #e8ecf3;
      --muted: #98a2b3;
      --accent: #3b82f6;
      --accent-text: #ffffff;
      --ok: #10b981;
      --warn: #f59e0b;
      --err: #ef4444;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    [data-theme="light"] {
      --bg: #f4f6f9;
      --surface: #ffffff;
      --surface-alt: #eef2f6;
      --border: #d0d7e2;
      --text: #111827;
      --muted: #4b5563;
      --accent: #2563eb;
      --accent-text: #ffffff;
      --ok: #059669;
      --warn: #d97706;
      --err: #dc2626;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: var(--sans);
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 12px 20px;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      gap: 12px;
      flex-wrap: wrap;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      font-weight: 700;
      font-size: 16px;
      letter-spacing: -0.01em;
    }
    .brand small {
      font-weight: 500;
      color: var(--muted);
      font-size: 12px;
    }
    .layout {
      display: grid;
      grid-template-columns: 280px 1fr;
      min-height: calc(100vh - 55px);
    }
    @media (max-width: 860px) {
      .layout { grid-template-columns: 1fr; }
    }
    aside {
      background: var(--surface);
      border-right: 1px solid var(--border);
      padding: 16px;
    }
    main {
      padding: 20px;
      max-width: 1200px;
      width: 100%;
    }
    h2, h3 { margin: 0 0 10px; font-size: 15px; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 16px;
      margin-bottom: 16px;
    }
    .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    input, select, button {
      font: inherit;
      font-size: 13px;
      border-radius: 6px;
      border: 1px solid var(--border);
      padding: 7px 10px;
      background: var(--surface-alt);
      color: var(--text);
    }
    button {
      cursor: pointer;
      font-weight: 600;
    }
    button.primary {
      background: var(--accent);
      color: var(--accent-text);
      border-color: var(--accent);
    }
    button:focus-visible, input:focus-visible, select:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .project-item {
      display: block;
      width: 100%;
      text-align: left;
      padding: 9px 10px;
      margin-bottom: 6px;
      background: transparent;
      border: 1px solid transparent;
    }
    .project-item.active {
      background: var(--surface-alt);
      border-color: var(--accent);
    }
    .badge {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      font-family: var(--mono);
      border: 1px solid var(--border);
    }
    .badge.ok { color: var(--ok); border-color: var(--ok); }
    .badge.warn { color: var(--warn); border-color: var(--warn); }
    .badge.err { color: var(--err); border-color: var(--err); }
    .tabs { display: flex; gap: 6px; margin-bottom: 14px; flex-wrap: wrap; }
    .tabs button[aria-selected="true"] {
      background: var(--accent);
      color: var(--accent-text);
      border-color: var(--accent);
    }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td {
      text-align: left;
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
    }
    th { color: var(--muted); font-weight: 600; }
    code { font-family: var(--mono); font-size: 12px; }
    .empty { color: var(--muted); font-size: 13px; padding: 12px 0; }
    .error-box {
      border: 1px solid var(--err);
      color: var(--err);
      padding: 10px 12px;
      border-radius: 6px;
      margin-bottom: 12px;
      font-size: 13px;
    }
    .artifact-preview {
      max-width: 240px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: #0b0d11;
    }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="4" stroke="currentColor" stroke-width="2"/>
        <path d="M7 15L12 7L17 15H7Z" stroke="#3b82f6" stroke-width="2"/>
      </svg>
      <span>DeftlyForge</span>
      <small>CAD Validation &amp; Provenance Workspace · Powered by Sculta</small>
    </div>
    <div class="row">
      <button id="theme-toggle" type="button">Toggle Light/Dark</button>
    </div>
  </header>

  <div class="layout">
    <aside aria-label="Projects">
      <h2>Projects</h2>
      <form id="create-project-form" class="row" style="margin-bottom: 12px;">
        <input id="proj-name" placeholder="New project name" required style="flex:1;" />
        <button type="submit" class="primary">Create</button>
      </form>
      <div id="project-list" class="empty">Loading projects...</div>
    </aside>

    <main>
      <div id="error-banner" class="error-box" hidden></div>
      <div id="workspace-empty" class="card">
        <h3>Select or create a CAD project</h3>
        <p class="empty">DeftlyForge inspects real <code>.sculta</code>, <code>.glb</code>, <code>.obj</code>, and <code>.stl</code> files using Sculta WASM and records SHA-256 provenance manifests.</p>
      </div>

      <div id="workspace-detail" hidden>
        <div class="card">
          <div class="row" style="justify-content: space-between;">
            <div>
              <h2 id="active-proj-title" style="margin-bottom:2px;"></h2>
              <div id="active-proj-meta" class="empty" style="padding:0;"></div>
            </div>
            <div class="row">
              <select id="profile-select" aria-label="Quality profile"></select>
              <button id="run-validate-btn" class="primary" type="button">Run Validation</button>
            </div>
          </div>
          <form id="register-file-form" class="row" style="margin-top:12px;">
            <input id="file-path-input" placeholder="Relative CAD path (e.g. examples/deftlyforge/flange.sculta)" required style="flex:1;" />
            <button type="submit">Register CAD File</button>
          </form>
        </div>

        <div class="tabs" role="tablist" aria-label="Workspace Sections">
          <button role="tab" aria-selected="true" data-tab="jobs">Jobs &amp; Diagnostics</button>
          <button role="tab" aria-selected="false" data-tab="artifacts">Artifacts</button>
          <button role="tab" aria-selected="false" data-tab="revisions">Revisions &amp; Diff</button>
          <button role="tab" aria-selected="false" data-tab="reviews">Reviews</button>
        </div>

        <section id="tab-jobs" class="card"></section>
        <section id="tab-artifacts" class="card" hidden></section>
        <section id="tab-revisions" class="card" hidden></section>
        <section id="tab-reviews" class="card" hidden></section>
      </div>
    </main>
  </div>

  <script>
    const state = { projects: [], profiles: [], activeProjectId: null, detail: null, activeTab: "jobs" };
    const savedTheme = localStorage.getItem("df-theme");
    if (savedTheme) document.documentElement.dataset.theme = savedTheme;

    document.getElementById("theme-toggle").addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      localStorage.setItem("df-theme", next);
    });

    function showError(msg) {
      const el = document.getElementById("error-banner");
      if (!msg) { el.hidden = true; el.textContent = ""; return; }
      el.hidden = false;
      el.textContent = msg;
    }

    async function api(path, opts) {
      const res = await fetch(path, opts);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "HTTP " + res.status);
      return data;
    }

    async function loadBoot() {
      try {
        showError("");
        const [pData, profData] = await Promise.all([api("/api/projects"), api("/api/profiles")]);
        state.projects = pData.projects || [];
        state.profiles = profData.profiles || [];
        renderProjectList();
        renderProfiles();
        if (!state.activeProjectId && state.projects.length > 0) {
          await selectProject(state.projects[0].id);
        }
      } catch (err) {
        showError(err.message);
      }
    }

    function renderProfiles() {
      const sel = document.getElementById("profile-select");
      sel.innerHTML = "";
      for (const p of state.profiles) {
        const opt = document.createElement("option");
        opt.value = p.name;
        opt.textContent = p.name;
        sel.appendChild(opt);
      }
    }

    function renderProjectList() {
      const box = document.getElementById("project-list");
      if (state.projects.length === 0) {
        box.innerHTML = '<div class="empty">No projects yet. Create one above.</div>';
        return;
      }
      box.innerHTML = "";
      for (const p of state.projects) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "project-item" + (p.id === state.activeProjectId ? " active" : "");
        btn.innerHTML = "<div><strong>" + p.name + "</strong></div><small style='color:var(--muted)'>" + p.slug + " · " + p.unit + "</small>";
        btn.onclick = () => selectProject(p.id);
        box.appendChild(btn);
      }
    }

    async function selectProject(id) {
      state.activeProjectId = id;
      renderProjectList();
      try {
        showError("");
        state.detail = await api("/api/projects/" + encodeURIComponent(id));
        document.getElementById("workspace-empty").hidden = true;
        document.getElementById("workspace-detail").hidden = false;
        const p = state.detail.project;
        document.getElementById("active-proj-title").textContent = p.name + " (" + p.slug + ")";
        document.getElementById("active-proj-meta").textContent = "Unit: " + p.unit + " · Default profile: " + p.default_profile + " · Registered files: " + state.detail.files.length;
        document.getElementById("profile-select").value = p.default_profile;
        renderActiveTab();
      } catch (err) {
        showError(err.message);
      }
    }

    function statusBadge(status) {
      const cls = status === "passed" || status === "approved" ? "ok" : status === "failed" || status === "rejected" ? "err" : "warn";
      return '<span class="badge ' + cls + '">' + status + "</span>";
    }

    function renderActiveTab() {
      if (!state.detail) return;
      for (const btn of document.querySelectorAll(".tabs button")) {
        const active = btn.dataset.tab === state.activeTab;
        btn.setAttribute("aria-selected", active ? "true" : "false");
        document.getElementById("tab-" + btn.dataset.tab).hidden = !active;
      }

      const jobsEl = document.getElementById("tab-jobs");
      if (state.detail.jobs.length === 0) {
        jobsEl.innerHTML = '<div class="empty">No validation jobs run yet. Register a CAD file and click Run Validation.</div>';
      } else {
        jobsEl.innerHTML = "<h3>Validation History</h3><table><thead><tr><th>Job</th><th>Profile</th><th>Status</th><th>Duration</th><th>Started</th></tr></thead><tbody>" +
          state.detail.jobs.map(j => "<tr><td><code>" + j.id.slice(0,8) + "</code></td><td>" + j.profile_name + "</td><td>" + statusBadge(j.status) + "</td><td>" + (j.duration_ms ?? "-") + " ms</td><td>" + j.started_at + "</td></tr>").join("") +
          "</tbody></table>";
      }

      const artEl = document.getElementById("tab-artifacts");
      if (state.detail.artifacts.length === 0) {
        artEl.innerHTML = '<div class="empty">No artifacts generated yet.</div>';
      } else {
        artEl.innerHTML = "<h3>Generated Artifacts</h3><div class='row'>" +
          state.detail.artifacts.slice(0, 12).map(a => {
            const url = "/api/artifacts/download?path=" + encodeURIComponent(a.rel_path);
            const preview = a.kind === "png" ? '<img class="artifact-preview" src="' + url + '" alt="' + a.rel_path + '" />' : "";
            return "<div class='card' style='margin:0;min-width:220px;'>" + preview + "<div><strong>" + a.kind.toUpperCase() + "</strong> (" + a.size_bytes + " B)</div><div><code>sha256:" + a.sha256.slice(0,12) + "</code></div><a href='" + url + "' target='_blank'>Download</a></div>";
          }).join("") + "</div>";
      }

      const revEl = document.getElementById("tab-revisions");
      revEl.innerHTML = "<h3>Revisions</h3>" + (state.detail.revisions.length === 0
        ? '<div class="empty">No revisions registered yet.</div>'
        : "<table><thead><tr><th>Label</th><th>Job</th><th>Created</th></tr></thead><tbody>" + state.detail.revisions.map(r => "<tr><td><strong>" + r.label + "</strong></td><td><code>" + r.job_id.slice(0,8) + "</code></td><td>" + r.created_at + "</td></tr>").join("") + "</tbody></table>");

      const revwEl = document.getElementById("tab-reviews");
      revwEl.innerHTML = "<h3>Engineering Reviews</h3>" + (state.detail.reviews.length === 0
        ? '<div class="empty">No reviews requested yet.</div>'
        : "<table><thead><tr><th>Revision</th><th>Requester</th><th>Reviewer</th><th>Status</th><th>Updated</th></tr></thead><tbody>" + state.detail.reviews.map(rv => "<tr><td><code>" + rv.revision_id.slice(0,8) + "</code></td><td>" + rv.requester + "</td><td>" + (rv.reviewer || "-") + "</td><td>" + statusBadge(rv.status) + "</td><td>" + rv.updated_at + "</td></tr>").join("") + "</tbody></table>");
    }

    for (const btn of document.querySelectorAll(".tabs button")) {
      btn.addEventListener("click", () => {
        state.activeTab = btn.dataset.tab;
        renderActiveTab();
      });
    }

    document.getElementById("create-project-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = document.getElementById("proj-name").value.trim();
      if (!name) return;
      try {
        const res = await api("/api/projects", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        });
        document.getElementById("proj-name").value = "";
        await loadBoot();
        await selectProject(res.project.id);
      } catch (err) { showError(err.message); }
    });

    document.getElementById("register-file-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!state.activeProjectId) return;
      const filePath = document.getElementById("file-path-input").value.trim();
      if (!filePath) return;
      try {
        await api("/api/projects/" + encodeURIComponent(state.activeProjectId) + "/files", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filePath }),
        });
        document.getElementById("file-path-input").value = "";
        await selectProject(state.activeProjectId);
      } catch (err) { showError(err.message); }
    });

    document.getElementById("run-validate-btn").addEventListener("click", async () => {
      if (!state.activeProjectId) return;
      try {
        showError("");
        const profileName = document.getElementById("profile-select").value;
        await api("/api/projects/" + encodeURIComponent(state.activeProjectId) + "/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ profileName }),
        });
        await selectProject(state.activeProjectId);
      } catch (err) { showError(err.message); }
    });

    loadBoot();
  </script>
</body>
</html>`;
}

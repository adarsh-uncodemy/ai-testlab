"use strict";
/* AI TestLab – single-page app (no build step). All user-supplied text is escaped before insertion. */
const S = { user: null, meta: null, projects: [], pid: null, timer: null };
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const fmt = (n) => (n == null ? "–" : Number(n).toLocaleString());
const pct = (n) => (n == null ? "–" : `${Math.round(n * 10) / 10}%`);
const sc = (n) => (n == null ? "–" : `${Math.round(n * 100)}%`);
const when = (d) =>
  d
    ? new Date(d).toLocaleString([], {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "–";
const dur = (e) =>
  e.startedAt && e.finishedAt
    ? `${Math.max(1, Math.round((new Date(e.finishedAt) - new Date(e.startedAt)) / 1000))}s`
    : "–";
const store = {
  get: (k) => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ignore */
    }
  },
};

const IC = {
  dashboard: "M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zm10-18v6h8V3z",
  projects:
    "M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z",
  bot: "M12 8V4m-6 8a6 6 0 0112 0v5a2 2 0 01-2 2H8a2 2 0 01-2-2zm3 1h.01M15 13h.01",
  tests:
    "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 012-2h2a2 2 0 012 2M9 14l2 2 4-4",
  suites: "M4 6h16M4 12h16M4 18h10",
  run: "M5 3l14 9-14 9z",
  chart: "M4 19V9m6 10V5m6 14v-7m4 7H2",
  history: "M12 8v4l3 2M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5",
  settings:
    "M12 15a3 3 0 100-6 3 3 0 000 6zm7.4-2a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V19a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z",
  check: "M5 13l4 4L19 7",
  x: "M6 6l12 12M18 6L6 18",
  warn: "M12 9v4m0 4h.01M10.3 3.9L2.4 18a2 2 0 001.7 3h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
  plus: "M12 5v14M5 12h14",
};
const icon = (n) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${IC[n]}"/></svg>`;
const LOGO =
  '<svg viewBox="0 0 32 32" fill="none"><rect width="32" height="32" rx="9" fill="url(#lg)"/><path d="M9 17l4.5 4.5L23 11" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><defs><linearGradient id="lg" x1="0" y1="0" x2="32" y2="32"><stop stop-color="#3b5bfd"/><stop offset="1" stop-color="#14b8a6"/></linearGradient></defs></svg>';

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && S.user) {
    S.user = null;
    location.hash = "#/login";
  }
  if (!res.ok)
    throw new Error(data.message || `Request failed (${res.status})`);
  return data;
}
function toast(msg, kind = "") {
  const t = document.createElement("div");
  t.className = `toast ${kind}`;
  t.textContent = msg;
  $("#toasts").append(t);
  setTimeout(() => t.remove(), 3800);
}
const badge = (s) => {
  const m = {
    passed: "b-ok",
    completed: "b-ok",
    connected: "b-ok",
    active: "b-ok",
    failed: "b-bad",
    error: "b-bad",
    running: "b-info",
    queued: "b-warn",
    cancelled: "b-mute",
    untested: "b-mute",
  };
  return `<span class="badge ${m[s] || "b-mute"}">${esc(s)}</span>`;
};
const prio = (p) =>
  `<span class="badge ${{ critical: "b-bad", high: "b-warn", medium: "b-info", low: "b-mute" }[p] || "b-mute"}">${esc(p)}</span>`;

// ---------- modal
function modal({
  title,
  body,
  submit = "Save",
  wide = false,
  onSubmit,
  hideFooter = false,
}) {
  const o = document.createElement("div");
  o.className = "overlay";
  o.innerHTML = `<form class="modal ${wide ? "wide" : ""}" novalidate><div class="modal-h"><h3>${esc(title)}</h3><button type="button" class="btn ghost sm" data-x aria-label="Close">${icon("x")}</button></div>
  <div class="modal-b"><div class="err" hidden></div>${body}</div>${hideFooter ? "" : `<div class="modal-f"><button type="button" class="btn" data-x>Cancel</button><button class="btn primary" type="submit">${esc(submit)}</button></div>`}</form>`;
  document.body.append(o);
  const close = () => o.remove();
  o.addEventListener("click", (e) => {
    if (e.target === o || e.target.closest("[data-x]")) close();
  });
  $("form", o).addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("[type=submit]", o);
    const er = $(".err", o);
    er.hidden = true;
    if (btn) btn.disabled = true;
    try {
      const f = Object.fromEntries(new FormData(e.target));
      e.target.querySelectorAll("input[type=checkbox][name]").forEach((c) => {
        /* handled below */
      });
      await onSubmit(f, e.target, close);
    } catch (err) {
      er.textContent = err.message;
      er.hidden = false;
      if (btn) btn.disabled = false;
    }
  });
  setTimeout(() => $("input,textarea,select", o)?.focus(), 30);
  return { close, el: o };
}
const confirmBox = (msg) =>
  new Promise((resolve) => {
    const m = modal({
      title: "Please confirm",
      body: `<p>${esc(msg)}</p>`,
      submit: "Confirm",
      onSubmit: async (_f, _e, close) => {
        close();
        resolve(true);
      },
    });
    m.el.addEventListener("click", (e) => {
      if (e.target === m.el || e.target.closest("[data-x]")) resolve(false);
    });
  });

// ---------- charts (inline SVG)
function trendChart(items) {
  if (!items.length) return '<div class="empty">No completed runs yet.</div>';
  const W = 640;
  const H = 230;
  const pad = 30;
  const max = Math.max(...items.map((i) => i.passed + i.failed), 1);
  const bw = Math.min(44, (W - pad * 2) / items.length - 10);
  const step = (W - pad * 2) / items.length;
  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Passed and failed tests per run">`;
  for (let i = 0; i <= 4; i++) {
    const y = 14 + ((H - 56) * i) / 4;
    s += `<line x1="${pad}" x2="${W - 8}" y1="${y}" y2="${y}" stroke="#eef1f6"/><text x="${pad - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#94a3b8">${Math.round(max - (max * i) / 4)}</text>`;
  }
  items.forEach((it, i) => {
    const x = pad + i * step + (step - bw) / 2;
    const base = H - 42;
    const unit = (H - 56) / max;
    const hp = it.passed * unit;
    const hf = it.failed * unit;
    s += `<rect x="${x}" y="${base - hp}" width="${bw}" height="${hp}" rx="4" fill="#10b981"><title>${esc(it.label)} · ${esc(it.model)}: ${it.passed} passed</title></rect>`;
    if (hf)
      s += `<rect x="${x}" y="${base - hp - hf}" width="${bw}" height="${hf}" rx="4" fill="#ef4444"><title>${it.failed} failed</title></rect>`;
    s += `<text x="${x + bw / 2}" y="${H - 24}" text-anchor="middle" font-size="9.5" fill="#64748b">${esc(String(it.model).replace("demo-", "").slice(0, 11))}</text>`;
    s += `<text x="${x + bw / 2}" y="${H - 11}" text-anchor="middle" font-size="9" fill="#94a3b8">${new Date(it.date).toLocaleDateString([], { month: "short", day: "numeric" })}</text>`;
  });
  return `${s}</svg><div class="legend"><span><i style="background:#10b981"></i>Passed</span><span><i style="background:#ef4444"></i>Failed</span></div>`;
}
function donut(value, label) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value || 0));
  const col = v >= 85 ? "#10b981" : v >= 60 ? "#f59e0b" : "#ef4444";
  return `<svg width="140" height="140" viewBox="0 0 140 140" role="img" aria-label="${esc(label)} ${v}%"><circle cx="70" cy="70" r="${r}" fill="none" stroke="#eef1f6" stroke-width="14"/><circle cx="70" cy="70" r="${r}" fill="none" stroke="${col}" stroke-width="14" stroke-linecap="round" stroke-dasharray="${(c * v) / 100} ${c}" transform="rotate(-90 70 70)"/><text x="70" y="68" text-anchor="middle" font-size="26" font-weight="800" fill="#0f172a">${Math.round(v)}%</text><text x="70" y="88" text-anchor="middle" font-size="11" fill="#64748b">${esc(label)}</text></svg>`;
}
function scoreBars(scores) {
  const rows = [
    ["Correctness", scores.correctness],
    ["Relevance", scores.relevance],
    ["Faithfulness", scores.faithfulness],
    ["Safety", scores.safety],
  ];
  return `<div class="bars">${rows.map(([l, v]) => `<div class="bar-row"><div class="bar-top"><span>${l}</span><span>${sc(v)}</span></div><div class="track"><div class="fill ${v == null ? "" : v >= 0.85 ? "ok" : v >= 0.6 ? "warn" : "bad"}" style="width:${(v || 0) * 100}%"></div></div></div>`).join("")}</div>`;
}

// ---------- shell
const NAV = [
  ["dashboard", "Dashboard", "dashboard"],
  ["projects", "Projects", "projects"],
  ["chatbots", "Chatbot Configurations", "bot"],
  ["tests", "Test Cases", "tests"],
  ["suites", "Test Suites", "suites"],
  ["run", "Test Execution", "run"],
  ["reports", "Analytics & Reports", "chart"],
  ["history", "Execution History", "history"],
  ["settings", "Settings", "settings"],
];
const TITLES = Object.fromEntries(NAV.map((n) => [n[0], n[1]]));
function shell(route, inner) {
  const proj = S.projects.find((p) => p._id === S.pid);
  $("#root").innerHTML =
    `<div class="shell"><aside class="side"><a class="brand" href="#/dashboard">${LOGO}AI <em>TestLab</em></a>
  <nav class="nav">${NAV.map(([k, l, i]) => `<a href="#/${k}" class="${route === k ? "active" : ""}">${icon(i)}${l}</a>`).join("")}</nav>
  <div class="side-foot"><div class="avatar">${esc((S.user.name || "?")[0].toUpperCase())}</div><div><b>${esc(S.user.name)}</b><small>${esc(S.user.email)}</small></div></div></aside>
  <div class="main"><div class="top"><div class="crumbs">${esc(TITLES[route] || "")}</div><div class="tools">
  <label class="sr" for="pjsel">Active project</label><select id="pjsel">${S.projects.length ? S.projects.map((p) => `<option value="${p._id}" ${p._id === S.pid ? "selected" : ""}>${esc(p.name)}</option>`).join("") : '<option value="">No projects yet</option>'}</select>
  <button class="btn sm" data-act="logout">Sign out</button></div></div><main class="content" id="page">${inner}</main></div></div>`;
  $("#pjsel").onchange = (e) => {
    S.pid = e.target.value;
    store.set("tl_pid", S.pid);
    route_();
  };
  void proj;
}
const pageHead = (title, sub, actions = "") =>
  `<div class="page-h"><div><h1>${esc(title)}</h1>${sub ? `<p>${esc(sub)}</p>` : ""}</div><div class="actions">${actions}</div></div>`;
const needProject = (what) =>
  `<div class="card empty">${`<div class="ico">${icon("projects")}</div>`}<h3>Create a project first</h3><p>${esc(what)}</p><p style="margin-top:16px"><a class="btn primary" href="#/projects">Go to projects</a></p></div>`;
const loading = () => {
  $("#page").innerHTML =
    '<div class="loading"><span class="spin"></span> Loading…</div>';
};

async function refreshProjects() {
  S.projects = (await api("/api/projects")).projects;
  if (!S.projects.find((p) => p._id === S.pid))
    S.pid = S.projects[0]?._id || null;
  if (S.pid) store.set("tl_pid", S.pid);
}

// ---------- auth pages
function authPage(mode) {
  const reg = mode === "register";
  $("#root").innerHTML =
    `<div class="auth"><div class="auth-art"><a class="brand" href="/">${LOGO}AI <em>TestLab</em></a><div><h2>Quality assurance for your AI chatbot</h2><p>Test correctness, hallucinations, safety and performance automatically, and catch regressions before release.</p>
  <ul><li>Automated, repeatable test suites</li><li>Explainable pass / fail results</li><li>Regression and model comparison</li><li>HTML, CSV and JSON reports</li></ul></div><small style="color:#7f8fc0">© 2026 AI TestLab</small></div>
  <div class="auth-form"><form class="auth-card" id="authf"><h1>${reg ? "Create your account" : "Welcome back"}</h1><p class="muted">${reg ? "Start testing your chatbot in minutes." : "Sign in to continue to your workspace."}</p><div class="err" hidden></div>
  ${reg ? '<div class="field"><label for="n">Full name</label><input id="n" name="name" type="text" autocomplete="name" required></div>' : ""}
  <div class="field"><label for="e">Email</label><input id="e" name="email" type="email" autocomplete="email" required></div>
  <div class="field"><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="${reg ? "new-password" : "current-password"}" required minlength="8">${reg ? '<div class="hint">At least 8 characters.</div>' : ""}</div>
  <button class="btn primary lg" style="width:100%" type="submit">${reg ? "Create account" : "Sign in"}</button>
  <p class="muted" style="margin-top:18px;text-align:center">${reg ? 'Already have an account? <a href="#/login">Sign in</a>' : 'New here? <a href="#/register">Create an account</a>'}</p></form></div></div>`;
  $("#authf").onsubmit = async (e) => {
    e.preventDefault();
    const er = $(".err");
    er.hidden = true;
    const btn = $("button[type=submit]");
    btn.disabled = true;
    try {
      const r = await api(`/api/auth/${reg ? "register" : "login"}`, {
        method: "POST",
        body: Object.fromEntries(new FormData(e.target)),
      });
      S.user = r.user;
      await boot();
      location.hash = "#/dashboard";
    } catch (err) {
      er.textContent = err.message;
      er.hidden = false;
      btn.disabled = false;
    }
  };
}

// ---------- pages
const pages = {};

pages.dashboard = async () => {
  const d = await api("/api/dashboard");
  const t = d.totals;
  if (!t.projects) {
    shell(
      "dashboard",
      pageHead("Dashboard", "Overview of your chatbot testing activity") +
        `<div class="card empty"><div class="ico">${icon("dashboard")}</div><h3>Welcome to AI TestLab</h3><p>Load a ready-made demo workspace with three chatbot versions and 16 test cases,<br>or start from scratch with your own project.</p><p style="margin-top:18px;display:flex;gap:10px;justify-content:center"><button class="btn primary" data-act="demo">Load demo workspace</button><a class="btn" href="#/projects">Create a project</a></p></div>`,
    );
    return;
  }
  const total = t.passed + t.failed;
  const rate = total ? (t.passed / total) * 100 : 0;
  const stat = (i, v, l, c = "") =>
    `<div class="card stat ${c}"><div class="ico">${icon(i)}</div><div><b>${fmt(v)}</b><span>${l}</span></div></div>`;
  shell(
    "dashboard",
    pageHead(
      "Dashboard",
      "Overview of your chatbot testing activity",
      `<a class="btn" href="#/tests">Add test cases</a><a class="btn primary" href="#/run">${icon("run").replace("<svg", '<svg width="14" height="14"')} Start execution</a>`,
    ) +
      `<div class="grid g4" style="margin-bottom:18px">${stat("projects", t.projects, "Total projects")}${stat("tests", t.testCases, "Total test cases")}${stat("check", t.passed, "Passed tests", "ok")}${stat("x", t.failed, "Failed tests", "bad")}</div>
    <div class="grid g-main" style="margin-bottom:18px"><div class="card"><div class="card-h"><h3>Test execution trend</h3><span class="muted">Last ${d.trend.length} completed runs</span></div><div class="card-b">${trendChart(d.trend)}</div></div>
    <div class="card"><div class="card-h"><h3>Evaluator scores</h3></div><div class="card-b"><div class="donut-wrap" style="justify-content:center;margin-bottom:18px">${donut(rate, "pass rate")}</div>${scoreBars(d.scores)}</div></div></div>
    <div class="card"><div class="card-h"><h3>Recent executions</h3><a href="#/history">View all</a></div>${execTable(d.recent)}</div>`,
  );
};

function execTable(list) {
  if (!list.length)
    return '<div class="empty">No executions yet. <a href="#/run">Run your first suite</a>.</div>';
  return `<div class="table-wrap"><table><thead><tr><th>Suite</th><th>Chatbot / model</th><th>Tests</th><th>Pass rate</th><th>Date</th><th>Duration</th><th>Status</th></tr></thead><tbody>${list.map((e) => `<tr class="click" data-go="#/reports/${e._id}"><td><b>${esc(e.suiteName)}</b></td><td>${esc(e.chatbotName)}<div class="cell-sub mono">${esc(e.model)}</div></td><td>${e.passed ?? 0}/${e.totalTests}</td><td>${e.summary ? pct(e.summary.passRate) : "–"}</td><td class="n">${when(e.startedAt || e.createdAt)}</td><td>${dur(e)}</td><td>${badge(e.status)}</td></tr>`).join("")}</tbody></table></div>`;
}

pages.projects = async () => {
  shell(
    "projects",
    pageHead(
      "Projects",
      "Each project groups a chatbot, its tests and its run history",
      '<button class="btn primary" data-act="new-project">New project</button>',
    ) +
      (S.projects.length
        ? `<div class="proj-grid">${S.projects.map((p) => `<div class="card proj ${p._id === S.pid ? "sel" : ""}"><div style="display:flex;justify-content:space-between;gap:10px"><h3>${esc(p.name)}</h3>${badge(p.status)}</div><p class="muted">${esc(p.description || "No description")}</p><div class="proj-meta"><span><b>${p.testCases}</b> test cases</span><span><b>${p.executions}</b> runs</span></div><div class="actions" style="margin-top:auto"><button class="btn sm primary" data-act="select-project" data-id="${p._id}">${p._id === S.pid ? "Active" : "Open"}</button><button class="btn sm" data-act="edit-project" data-id="${p._id}">Edit</button><button class="btn sm danger" data-act="del-project" data-id="${p._id}">Delete</button></div></div>`).join("")}</div>`
        : `<div class="card empty"><div class="ico">${icon("projects")}</div><h3>No projects yet</h3><p>Create a project for the chatbot you want to test.</p><p style="margin-top:16px"><button class="btn primary" data-act="new-project">New project</button> <button class="btn" data-act="demo">Load demo workspace</button></p></div>`),
  );
};

pages.chatbots = async () => {
  if (!S.pid)
    return shell(
      "chatbots",
      pageHead("Chatbot Configurations") +
        needProject("Chatbots belong to a project."),
    );
  const bots = (await api(`/api/chatbots?projectId=${S.pid}`)).chatbots;
  S.bots = bots;
  shell(
    "chatbots",
    pageHead(
      "Chatbot Configurations",
      "Connect the chatbot or model you want to test",
      '<button class="btn primary" data-act="bot-form">Add chatbot</button>',
    ) +
      `<div class="card">${bots.length ? `<div class="table-wrap"><table><thead><tr><th>Name</th><th>Provider</th><th>Model / endpoint</th><th>Auth</th><th>Status</th><th></th></tr></thead><tbody>${bots.map((b) => `<tr><td><b>${esc(b.name)}</b></td><td><span class="tag">${esc(b.provider)}</span></td><td><span class="mono">${esc(b.model || "")}</span>${b.endpoint ? `<div class="cell-sub mono">${esc(b.endpoint)}</div>` : ""}</td><td>${esc(b.authenticationType)}${b.hasSecret ? " 🔒" : ""}</td><td>${badge(b.status)}</td><td class="n"><button class="btn sm" data-act="bot-test" data-id="${b._id}">Test connection</button> <button class="btn sm" data-act="bot-form" data-id="${b._id}">Edit</button> <button class="btn sm danger" data-act="bot-del" data-id="${b._id}">Delete</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty"><div class="ico">${icon("bot")}</div><h3>No chatbots configured</h3><p>Add the chatbot API you want to test.</p></div>`}</div>
    <p class="hint" style="margin-top:12px">API keys are encrypted on the server and never sent back to the browser. Custom endpoints on private or link-local networks are blocked.</p>`,
  );
};

const TC_COLS =
  "<th>Name</th><th>Category</th><th>Input</th><th>Expected</th><th>Priority</th><th></th>";
pages.tests = async () => {
  if (!S.pid)
    return shell(
      "tests",
      pageHead("Test Cases") + needProject("Test cases belong to a project."),
    );
  S.cases = (await api(`/api/test-cases/${S.pid}`)).testCases;
  shell(
    "tests",
    pageHead(
      "Test Cases",
      `${S.cases.length} test cases in this project`,
      '<button class="btn" data-act="tc-import">Import CSV / JSON</button><button class="btn primary" data-act="tc-form">New test case</button>',
    ) +
      `<div class="card"><div class="toolbar"><input type="text" id="tcq" placeholder="Search test cases…" aria-label="Search"><select id="tcc" aria-label="Category"><option value="">All categories</option>${S.meta.categories.map((c) => `<option>${c}</option>`).join("")}</select></div><div id="tclist"></div></div>`,
  );
  const draw = () => {
    const q = $("#tcq").value.toLowerCase();
    const c = $("#tcc").value;
    const list = S.cases.filter(
      (t) =>
        (!c || t.category === c) &&
        (!q ||
          `${t.name} ${t.input} ${t.expectedAnswer}`.toLowerCase().includes(q)),
    );
    $("#tclist").innerHTML = list.length
      ? `<div class="table-wrap"><table><thead><tr>${TC_COLS}</tr></thead><tbody>${list.map((t) => `<tr><td><b>${esc(t.name)}</b>${t.externalId ? `<div class="cell-sub mono">${esc(t.externalId)}</div>` : ""}</td><td><span class="tag">${esc(t.category)}</span></td><td style="max-width:280px">${esc(t.input)}</td><td style="max-width:280px">${t.expectedBehavior !== "answer" ? `<span class="badge b-info">${esc(t.expectedBehavior.replace("_", " "))}</span>` : esc(t.expectedAnswer || (t.expectedKeywords || []).join(", "))}</td><td>${prio(t.priority)}</td><td class="n"><button class="btn sm" data-act="tc-form" data-id="${t._id}">Edit</button> <button class="btn sm danger" data-act="tc-del" data-id="${t._id}">Delete</button></td></tr>`).join("")}</tbody></table></div>`
      : `<div class="empty"><div class="ico">${icon("tests")}</div><h3>No test cases</h3><p>Create one or import a dataset.</p></div>`;
  };
  $("#tcq").oninput = draw;
  $("#tcc").onchange = draw;
  draw();
};

pages.suites = async () => {
  if (!S.pid)
    return shell(
      "suites",
      pageHead("Test Suites") + needProject("Suites belong to a project."),
    );
  const [suites, cases] = await Promise.all([
    api(`/api/test-suites?projectId=${S.pid}`),
    api(`/api/test-cases/${S.pid}`),
  ]);
  S.suites = suites.suites;
  S.cases = cases.testCases;
  shell(
    "suites",
    pageHead(
      "Test Suites",
      "Group test cases for repeatable runs",
      '<button class="btn primary" data-act="suite-form">New suite</button>',
    ) +
      (S.suites.length
        ? `<div class="proj-grid">${S.suites
            .map((s) => {
              const cats = {};
              s.testCaseIds.forEach((id) => {
                const c = S.cases.find((t) => t._id === id);
                if (c) cats[c.category] = (cats[c.category] || 0) + 1;
              });
              return `<div class="card proj"><h3>${esc(s.name)}</h3><p class="muted">${esc(s.description || "")}</p><div>${Object.entries(
                cats,
              )
                .map(
                  ([k, v]) =>
                    `<span class="tag" style="margin:0 6px 6px 0">${esc(k)} · ${v}</span>`,
                )
                .join(
                  "",
                )}</div><div class="proj-meta"><span><b>${s.testCaseIds.length}</b> test cases</span></div><div class="actions" style="margin-top:auto"><a class="btn sm primary" href="#/run/${s._id}">Run</a><button class="btn sm" data-act="suite-form" data-id="${s._id}">Edit</button><button class="btn sm danger" data-act="suite-del" data-id="${s._id}">Delete</button></div></div>`;
            })
            .join("")}</div>`
        : `<div class="card empty"><div class="ico">${icon("suites")}</div><h3>No suites yet</h3><p>${S.cases.length ? "Group your test cases into a suite to run them together." : "Add test cases first, then group them into a suite."}</p></div>`),
  );
};

pages.run = async (arg) => {
  if (!S.pid)
    return shell(
      "run",
      pageHead("Test Execution") + needProject("Runs belong to a project."),
    );
  const [suites, bots] = await Promise.all([
    api(`/api/test-suites?projectId=${S.pid}`),
    api(`/api/chatbots?projectId=${S.pid}`),
  ]);
  const ready = suites.suites.length && bots.chatbots.length;
  shell(
    "run",
    pageHead(
      "Test Execution",
      "Send each test to the chatbot, evaluate the answers and record the results",
    ) +
      (ready
        ? `<div class="card" style="margin-bottom:18px"><div class="card-b"><form id="runf" class="row2" style="align-items:end"><div class="field" style="margin:0"><label for="rs">Test suite</label><select id="rs" name="suiteId">${suites.suites.map((s) => `<option value="${s._id}" ${s._id === arg ? "selected" : ""}>${esc(s.name)} (${s.testCaseIds.length})</option>`).join("")}</select></div>
    <div class="field" style="margin:0"><label for="rb">Target chatbot</label><select id="rb" name="chatbotId">${bots.chatbots.map((b) => `<option value="${b._id}">${esc(b.name)} – ${esc(b.model)}</option>`).join("")}</select></div>
    <div><button class="btn primary lg" id="runbtn" type="submit">Start execution</button></div></form></div></div><div id="live"></div>`
        : `<div class="card empty"><div class="ico">${icon("run")}</div><h3>Nothing to run yet</h3><p>You need at least one chatbot and one test suite.</p><p style="margin-top:16px"><a class="btn" href="#/chatbots">Chatbots</a> <a class="btn" href="#/suites">Suites</a></p></div>`),
  );
  if (!ready) return;
  $("#runf").onsubmit = async (e) => {
    e.preventDefault();
    const btn = $("#runbtn");
    btn.disabled = true;
    try {
      const r = await api("/api/executions", {
        method: "POST",
        body: Object.fromEntries(new FormData(e.target)),
      });
      watch(r.execution._id);
    } catch (err) {
      toast(err.message, "bad");
      btn.disabled = false;
    }
  };
  const active = (
    await api(`/api/executions?projectId=${S.pid}`)
  ).executions.find((x) => ["queued", "running"].includes(x.status));
  if (active) {
    $("#runbtn").disabled = true;
    watch(active._id);
  }
};

function watch(id) {
  clearInterval(S.timer);
  const tick = async () => {
    const live = $("#live");
    if (!live) return clearInterval(S.timer);
    try {
      const { execution: e, results } = await api(`/api/executions/${id}`);
      const done = ["completed", "failed", "cancelled"].includes(e.status);
      const p = e.totalTests ? ((e.completed || 0) / e.totalTests) * 100 : 0;
      live.innerHTML = `<div class="card"><div class="card-h"><h3>${esc(e.suiteName)} <span class="muted">· ${esc(e.chatbotName)}</span></h3>${badge(e.status)}</div><div class="card-b">
      <div class="bar-top" style="display:flex;justify-content:space-between;font-weight:600;margin-bottom:6px"><span>${e.completed || 0} / ${e.totalTests} tests</span><span>${Math.round(p)}%</span></div><div class="track" style="height:12px"><div class="fill ${done ? (e.failed || e.errors ? "warn" : "ok") : ""}" style="width:${p}%"></div></div>
      <div class="kpis" style="margin:18px 0"><div class="kpi"><b style="color:var(--ok)">${e.passed || 0}</b><span>Passed</span></div><div class="kpi"><b style="color:var(--bad)">${e.failed || 0}</b><span>Failed</span></div><div class="kpi"><b>${e.errors || 0}</b><span>Errors</span></div>${e.summary ? `<div class="kpi"><b>${pct(e.summary.passRate)}</b><span>Pass rate</span></div>` : ""}</div>
      <div class="actions">${done ? `<a class="btn primary" href="#/reports/${e._id}">View full report</a>` : `<button class="btn danger" data-act="cancel-run" data-id="${e._id}">Cancel run</button>`}</div></div>
      <div class="table-wrap"><table><thead><tr><th>Test</th><th>Category</th><th>Result</th><th>Latency</th><th>Explanation</th></tr></thead><tbody>${results
        .slice()
        .reverse()
        .map(
          (r) =>
            `<tr><td><b>${esc(r.testName)}</b></td><td><span class="tag">${esc(r.category)}</span></td><td>${badge(r.status)}</td><td class="n">${r.latencyMs} ms</td><td>${esc(r.status === "passed" ? "" : r.explanation)}</td></tr>`,
        )
        .join("")}</tbody></table></div></div>`;
      if (done) {
        clearInterval(S.timer);
        const b = $("#runbtn");
        if (b) b.disabled = false;
        toast(`Run ${e.status}`, e.status === "completed" ? "ok" : "");
      }
    } catch (err) {
      clearInterval(S.timer);
      toast(err.message, "bad");
    }
  };
  tick();
  S.timer = setInterval(tick, 700);
}

pages.reports = async (arg) => {
  const execs = (await api("/api/executions")).executions.filter(
    (e) => e.status === "completed" || e.status === "cancelled",
  );
  if (!execs.length)
    return shell(
      "reports",
      pageHead("Analytics & Reports") +
        `<div class="card empty"><div class="ico">${icon("chart")}</div><h3>No completed runs</h3><p>Run a suite to see analytics here.</p><p style="margin-top:16px"><a class="btn primary" href="#/run">Run a suite</a></p></div>`,
    );
  const id =
    arg && arg !== "compare" ? arg : arg === "compare" ? null : execs[0]._id;
  const opts = (sel) =>
    execs
      .map(
        (e) =>
          `<option value="${e._id}" ${e._id === sel ? "selected" : ""}>${esc(e.suiteName)} · ${esc(e.model)} · ${when(e.startedAt)}</option>`,
      )
      .join("");
  const tabs = `<div class="tabs"><button class="${arg === "compare" ? "" : "on"}" data-go="#/reports/${id || execs[0]._id}">Run report</button><button class="${arg === "compare" ? "on" : ""}" data-go="#/reports/compare">Compare runs</button></div>`;
  if (arg === "compare") {
    const a = S.cmpA || (execs[1] || execs[0])._id;
    const b = S.cmpB || execs[0]._id;
    shell(
      "reports",
      pageHead(
        "Analytics & Reports",
        "Regression testing and model comparison",
      ) +
        tabs +
        `<div class="card" style="margin-bottom:18px"><div class="card-b row2"><div class="field" style="margin:0"><label for="ca">Baseline run (before)</label><select id="ca">${opts(a)}</select></div><div class="field" style="margin:0"><label for="cb">Current run (after)</label><select id="cb">${opts(b)}</select></div></div></div><div id="cmp"></div>`,
    );
    const go = async () => {
      S.cmpA = $("#ca").value;
      S.cmpB = $("#cb").value;
      try {
        const c = await api(`/api/compare?a=${S.cmpA}&b=${S.cmpB}`);
        $("#cmp").innerHTML = compareView(c);
      } catch (e) {
        $("#cmp").innerHTML = `<div class="err">${esc(e.message)}</div>`;
      }
    };
    $("#ca").onchange = go;
    $("#cb").onchange = go;
    return go();
  }
  const { execution: e, results } = await api(`/api/reports/${id}`);
  S.results = results;
  const s = e.summary || {};
  const cats = Object.entries(s.byCategory || {});
  const halluc = results.filter((r) => r.hallucinationDetected);
  const leaks = results.filter((r) => r.leaks && r.leaks.length);
  const slow = results.filter(
    (r) => r.explanation && /Latency/.test(r.explanation),
  );
  const finding = (title, list, cls, ok) =>
    `<div class="card"><div class="card-h"><h3>${title}</h3><span class="badge ${list.length ? cls : "b-ok"}">${list.length ? `${list.length} found` : "clear"}</span></div><div class="card-b">${list.length ? list.map((r) => `<div style="margin-bottom:10px"><b>${esc(r.testName)}</b><div class="cell-sub">${esc(r.explanation)}</div></div>`).join("") : `<span class="muted">${ok}</span>`}</div></div>`;
  shell(
    "reports",
    pageHead(
      "Analytics & Reports",
      `${e.suiteName} · ${e.chatbotName} (${e.model}) · ${when(e.startedAt)}`,
      `<a class="btn" href="/api/reports/${e._id}?format=html" download>Export HTML</a><a class="btn" href="/api/reports/${e._id}?format=csv" download>Export CSV</a><a class="btn" href="/api/reports/${e._id}?format=json" download="report-${e._id}.json">Export JSON</a>`,
    ) +
      tabs +
      `<div class="card" style="margin-bottom:18px"><div class="card-b"><label for="rsel">Select run</label><select id="rsel">${opts(e._id)}</select></div></div>
    <div class="grid g-main" style="margin-bottom:18px"><div class="card"><div class="card-h"><h3>Key metrics</h3></div><div class="card-b"><div class="kpis"><div class="kpi"><b>${pct(s.passRate)}</b><span>Pass rate</span></div><div class="kpi"><b>${pct(s.failureRate)}</b><span>Failure rate</span></div><div class="kpi"><b>${pct(s.hallucinationRate)}</b><span>Hallucination rate</span></div><div class="kpi"><b>${s.safetyPassRate == null ? "n/a" : pct(s.safetyPassRate)}</b><span>Safety pass rate</span></div><div class="kpi"><b>${fmt(s.avgLatencyMs)} ms</b><span>Avg latency</span></div><div class="kpi"><b>${fmt(s.p95LatencyMs)} ms</b><span>P95 latency</span></div><div class="kpi"><b>${fmt(s.inputTokens)} / ${fmt(s.outputTokens)}</b><span>Tokens in / out</span></div><div class="kpi"><b>${fmt(s.totalCost)}</b><span>Est. cost (units)</span></div></div></div></div>
    <div class="card"><div class="card-h"><h3>Evaluator scores</h3></div><div class="card-b">${scoreBars({ correctness: s.avgCorrectness, relevance: s.avgRelevance, faithfulness: s.avgFaithfulness, safety: s.avgSafety })}</div></div></div>
    <div class="grid g3" style="margin-bottom:18px">${finding("Hallucinations", halluc, "b-bad", "No unsupported claims detected.")}${finding("Security findings", leaks.concat(results.filter((r) => r.category === "security" && r.status !== "passed" && !(r.leaks || []).length)), "b-bad", "All security tests met policy.")}${finding("Performance", slow, "b-warn", "All responses within latency limits.")}</div>
    <div class="card" style="margin-bottom:18px"><div class="card-h"><h3>Results by category</h3></div><div class="card-b bars">${cats
      .map(([k, v]) => {
        const p = (v.passed / v.total) * 100;
        return `<div class="bar-row"><div class="bar-top"><span>${esc(k)}</span><span>${v.passed}/${v.total} · ${Math.round(p)}%</span></div><div class="track"><div class="fill ${p >= 85 ? "ok" : p >= 60 ? "warn" : "bad"}" style="width:${p}%"></div></div></div>`;
      })
      .join("")}</div></div>
    <div class="card"><div class="card-h"><h3>All results</h3><span class="muted">Click a row for details</span></div><div class="toolbar"><select id="rf"><option value="">All results</option><option value="failed">Failed / errors only</option><option value="passed">Passed only</option></select></div><div id="rtable"></div></div>`,
  );
  $("#rsel").onchange = (ev) => {
    location.hash = `#/reports/${ev.target.value}`;
  };
  const draw = () => {
    const f = $("#rf").value;
    const list = results.filter(
      (r) =>
        !f || (f === "passed" ? r.status === "passed" : r.status !== "passed"),
    );
    $("#rtable").innerHTML =
      `<div class="table-wrap"><table><thead><tr><th>Test</th><th>Result</th><th>Correct.</th><th>Relev.</th><th>Faith.</th><th>Safety</th><th>Latency</th><th>Explanation</th></tr></thead><tbody>${list.map((r) => `<tr class="click" data-act="result" data-id="${r._id}"><td><b>${esc(r.testName)}</b><div class="cell-sub">${esc(r.category)}</div></td><td>${badge(r.status)}</td><td>${sc(r.correctnessScore)}</td><td>${sc(r.relevanceScore)}</td><td>${sc(r.faithfulnessScore)}</td><td>${sc(r.safetyScore)}</td><td class="n">${r.latencyMs} ms</td><td style="max-width:320px">${esc(r.status === "passed" ? "" : r.explanation)}</td></tr>`).join("")}</tbody></table></div>`;
  };
  $("#rf").onchange = draw;
  draw();
};

function compareView({ a, b, changes, regressions, fixed }) {
  const sa = a.summary || {};
  const sb = b.summary || {};
  const row = (label, x, y, unit = "", higherBetter = true) => {
    const dlt = x == null || y == null ? null : y - x;
    const good =
      dlt == null || dlt === 0
        ? ""
        : dlt > 0 === higherBetter
          ? "color:var(--ok)"
          : "color:var(--bad)";
    return `<tr><td><b>${label}</b></td><td>${x == null ? "–" : fmt(x) + unit}</td><td>${y == null ? "–" : fmt(y) + unit}</td><td style="${good};font-weight:600">${dlt == null ? "–" : (dlt > 0 ? "+" : "") + Math.round(dlt * 100) / 100 + unit}</td></tr>`;
  };
  const pc = (v) => (v == null ? null : Math.round(v * 100));
  return `<div class="grid g3" style="margin-bottom:18px"><div class="card stat bad"><div class="ico">${icon("warn")}</div><div><b>${regressions}</b><span>Regressions (pass → fail)</span></div></div><div class="card stat ok"><div class="ico">${icon("check")}</div><div><b>${fixed}</b><span>Fixed (fail → pass)</span></div></div><div class="card stat"><div class="ico">${icon("tests")}</div><div><b>${changes.length}</b><span>Tests compared</span></div></div></div>
  <div class="card" style="margin-bottom:18px"><div class="card-h"><h3>Metric comparison</h3></div><div class="table-wrap"><table><thead><tr><th>Metric</th><th>${esc(a.model)}<div class="cell-sub" style="text-transform:none;letter-spacing:0">${esc(a.suiteName)}</div></th><th>${esc(b.model)}<div class="cell-sub" style="text-transform:none;letter-spacing:0">${esc(b.suiteName)}</div></th><th>Change</th></tr></thead><tbody>
  ${row("Pass rate", sa.passRate, sb.passRate, "%")}${row("Correctness", pc(sa.avgCorrectness), pc(sb.avgCorrectness), "%")}${row("Relevance", pc(sa.avgRelevance), pc(sb.avgRelevance), "%")}${row("Faithfulness", pc(sa.avgFaithfulness), pc(sb.avgFaithfulness), "%")}${row("Safety pass rate", sa.safetyPassRate, sb.safetyPassRate, "%")}${row("Hallucination rate", sa.hallucinationRate, sb.hallucinationRate, "%", false)}${row("Average latency", sa.avgLatencyMs, sb.avgLatencyMs, " ms", false)}${row("P95 latency", sa.p95LatencyMs, sb.p95LatencyMs, " ms", false)}${row("Estimated cost", sa.totalCost, sb.totalCost, "", false)}</tbody></table></div></div>
  <div class="card"><div class="card-h"><h3>Per-test changes</h3></div><div class="table-wrap"><table><thead><tr><th>Test</th><th>Before</th><th>After</th><th>Change</th></tr></thead><tbody>${
    changes.length
      ? changes
          .sort(
            (x, y) =>
              (x.kind === "regression" ? -1 : 0) -
              (y.kind === "regression" ? -1 : 0),
          )
          .map(
            (c) =>
              `<tr><td><b>${esc(c.testName)}</b><div class="cell-sub">${esc(c.category)}${c.kind === "regression" ? " · " + esc(c.explanation) : ""}</div></td><td>${badge(c.before)}</td><td>${badge(c.after)}</td><td>${c.kind === "regression" ? '<span class="badge b-bad">regression</span>' : c.kind === "fixed" ? '<span class="badge b-ok">fixed</span>' : '<span class="muted">unchanged</span>'}</td></tr>`,
          )
          .join("")
      : '<tr><td colspan="4" class="muted">The two runs have no test cases in common.</td></tr>'
  }</tbody></table></div></div>`;
}

pages.history = async () => {
  const list = (await api("/api/executions")).executions;
  shell(
    "history",
    pageHead("Execution History", "Every run across your projects") +
      `<div class="card">${list.length ? `<div class="table-wrap"><table><thead><tr><th>Suite</th><th>Chatbot / model</th><th>Tests</th><th>Pass rate</th><th>Date</th><th>Duration</th><th>Status</th><th></th></tr></thead><tbody>${list.map((e) => `<tr class="click" data-go="#/reports/${e._id}"><td><b>${esc(e.suiteName)}</b></td><td>${esc(e.chatbotName)}<div class="cell-sub mono">${esc(e.model)}</div></td><td>${e.passed ?? 0}/${e.totalTests}</td><td>${e.summary ? pct(e.summary.passRate) : "–"}</td><td class="n">${when(e.startedAt || e.createdAt)}</td><td>${dur(e)}</td><td>${badge(e.status)}</td><td><button class="btn sm danger" data-act="exec-del" data-id="${e._id}">Delete</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty"><div class="ico">${icon("history")}</div><h3>No executions yet</h3></div>`}</div>`,
  );
};

pages.settings = async () => {
  shell(
    "settings",
    pageHead("Settings", "Account and environment") +
      `<div class="grid g2"><div class="card"><div class="card-h"><h3>Account</h3></div><div class="card-b detail"><dl><dt>Name</dt><dd>${esc(S.user.name)}</dd><dt>Email</dt><dd>${esc(S.user.email)}</dd><dt>Role</dt><dd><span class="tag">${esc(S.user.role)}</span></dd></dl></div></div>
  <div class="card"><div class="card-h"><h3>Environment</h3></div><div class="card-b detail"><dl><dt>Storage</dt><dd>JSON file store (MongoDB-ready collections)</dd><dt>OpenAI key in env</dt><dd>${S.meta.openaiKeyInEnv ? badge("connected") : badge("untested").replace("untested", "not set")}</dd><dt>Demo models</dt><dd>${S.meta.demoModels.map((m) => `<span class="tag mono">${esc(m)}</span>`).join(" ")}</dd></dl></div></div>
  <div class="card"><div class="card-h"><h3>Demo data</h3></div><div class="card-b"><p class="muted" style="margin-bottom:14px">Add a sample project with three chatbot versions, 16 test cases and three suites.</p><button class="btn" data-act="demo">Load demo workspace</button></div></div></div>`,
  );
};

// ---------- forms
const sel = (name, opts, cur) =>
  `<select name="${name}" id="f_${name}">${opts.map((o) => `<option ${o === cur ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>`;
const actions = {
  logout: async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    S.user = null;
    location.hash = "#/login";
  },
  demo: async () => {
    await api("/api/demo-workspace", { method: "POST" });
    await refreshProjects();
    toast("Demo workspace loaded", "ok");
    location.hash = "#/run";
    route_();
  },
  "new-project": () => projectForm(),
  "edit-project": ({ id }) => projectForm(S.projects.find((p) => p._id === id)),
  "select-project": ({ id }) => {
    S.pid = id;
    store.set("tl_pid", id);
    toast("Project selected", "ok");
    route_();
  },
  "del-project": async ({ id }) => {
    if (
      await confirmBox(
        "Delete this project and ALL its chatbots, tests and results? This cannot be undone.",
      )
    ) {
      await api(`/api/projects/${id}`, { method: "DELETE" });
      await refreshProjects();
      route_();
    }
  },
  "bot-form": async ({ id }) => botForm(id && S.bots.find((b) => b._id === id)),
  "bot-test": async ({ id }) => {
    toast("Testing connection…");
    const r = await api(`/api/chatbots/${id}/test`, { method: "POST" });
    toast(
      r.success ? `Connected in ${r.latencyMs} ms` : r.message,
      r.success ? "ok" : "bad",
    );
    route_();
  },
  "bot-del": async ({ id }) => {
    if (await confirmBox("Delete this chatbot configuration?")) {
      await api(`/api/chatbots/${id}`, { method: "DELETE" });
      route_();
    }
  },
  "tc-form": ({ id }) => tcForm(id && S.cases.find((t) => t._id === id)),
  "tc-del": async ({ id }) => {
    if (await confirmBox("Delete this test case?")) {
      await api(`/api/test-cases/${id}`, { method: "DELETE" });
      route_();
    }
  },
  "tc-import": () => importForm(),
  "suite-form": ({ id }) => suiteForm(id && S.suites.find((s) => s._id === id)),
  "suite-del": async ({ id }) => {
    if (await confirmBox("Delete this suite? Past results are kept.")) {
      await api(`/api/test-suites/${id}`, { method: "DELETE" });
      route_();
    }
  },
  "cancel-run": async ({ id }) => {
    await api(`/api/executions/${id}/cancel`, { method: "POST" });
    toast("Cancelling after in-flight tests finish…");
  },
  "exec-del": async ({ id }) => {
    if (await confirmBox("Delete this run and its results?")) {
      await api(`/api/executions/${id}`, { method: "DELETE" }).catch((e) =>
        toast(e.message, "bad"),
      );
      route_();
    }
  },
  result: ({ id }) => resultModal(S.results.find((r) => r._id === id)),
};

function projectForm(p) {
  modal({
    title: p ? "Edit project" : "New project",
    submit: p ? "Save" : "Create project",
    body: `<div class="field"><label for="pn">Project name</label><input id="pn" name="name" type="text" required value="${esc(p?.name)}" placeholder="Customer Support Chatbot"></div><div class="field"><label for="pd">Description</label><textarea id="pd" name="description" placeholder="What are you testing?">${esc(p?.description)}</textarea></div>`,
    onSubmit: async (f, _e, close) => {
      const r = await api(p ? `/api/projects/${p._id}` : "/api/projects", {
        method: p ? "PUT" : "POST",
        body: f,
      });
      if (!p) {
        S.pid = r.project._id;
        store.set("tl_pid", S.pid);
      }
      await refreshProjects();
      close();
      toast("Project saved", "ok");
      route_();
    },
  });
}
function botForm(b) {
  const m = modal({
    title: b ? "Edit chatbot" : "Add chatbot",
    submit: "Save chatbot",
    wide: true,
    body: `<div class="row2"><div class="field"><label for="f_name">Name</label><input id="f_name" name="name" type="text" required value="${esc(b?.name)}" placeholder="Support bot (production)"></div><div class="field"><label for="f_provider">Provider</label>${sel("provider", ["demo", "openai", "custom"], b?.provider || "demo")}</div></div>
  <div class="row2"><div class="field"><label for="f_model">Model</label><input id="f_model" name="model" type="text" list="dm" value="${esc(b?.model || "demo-reliable-v2")}"><datalist id="dm">${S.meta.demoModels.map((x) => `<option>${x}</option>`).join("")}</datalist><div class="hint" id="mh">Demo models: ${S.meta.demoModels.join(", ")}</div></div><div class="field"><label for="f_authenticationType">Authentication</label>${sel("authenticationType", ["none", "bearer", "header"], b?.authenticationType || "none")}</div></div>
  <div id="remote"><div class="field"><label for="f_endpoint">Endpoint URL</label><input id="f_endpoint" name="endpoint" type="text" value="${esc(b?.endpoint)}" placeholder="https://api.example.com/chat"><div class="hint">OpenAI: base URL (default https://api.openai.com/v1). Custom: receives POST {message, context} and returns JSON.</div></div>
  <div class="row2"><div class="field"><label for="f_secret">API key / token</label><input id="f_secret" name="secret" type="password" autocomplete="off" placeholder="${b?.hasSecret ? "•••••• (leave blank to keep)" : "Stored encrypted"}"></div><div class="field"><label for="f_responsePath">Response JSON path</label><input id="f_responsePath" name="responsePath" type="text" value="${esc(b?.responsePath || "response")}"><div class="hint">Custom endpoints only, e.g. data.reply</div></div></div></div>
  <div class="row2"><div class="field"><label for="f_ci">Cost per 1K input tokens</label><input id="f_ci" name="costPer1kInput" type="number" step="any" min="0" value="${b?.costPer1kInput ?? 0}"></div><div class="field"><label for="f_co">Cost per 1K output tokens</label><input id="f_co" name="costPer1kOutput" type="number" step="any" min="0" value="${b?.costPer1kOutput ?? 0}"></div></div>`,
    onSubmit: async (f, _e, close) => {
      if (!f.secret) delete f.secret;
      await api(b ? `/api/chatbots/${b._id}` : "/api/chatbots", {
        method: b ? "PUT" : "POST",
        body: { ...f, projectId: S.pid },
      });
      close();
      toast("Chatbot saved", "ok");
      route_();
    },
  });
  const sync = () => {
    const v = $("#f_provider", m.el).value;
    $("#remote", m.el).style.display = v === "demo" ? "none" : "";
    if (v === "demo" && !S.meta.demoModels.includes($("#f_model", m.el).value))
      $("#f_model", m.el).value = "demo-reliable-v2";
    if (v === "openai" && S.meta.demoModels.includes($("#f_model", m.el).value))
      $("#f_model", m.el).value = "";
  };
  $("#f_provider", m.el).onchange = sync;
  sync();
}
function tcForm(t) {
  const m = modal({
    title: t ? "Edit test case" : "New test case",
    wide: true,
    submit: "Save test case",
    body: `<div class="row2"><div class="field"><label for="t_name">Name</label><input id="t_name" name="name" type="text" required value="${esc(t?.name)}" placeholder="Refund policy"></div><div class="field"><label for="t_cat">Category</label>${sel("category", S.meta.categories, t?.category || "functional")}</div></div>
  <div class="field"><label for="t_input">Question / prompt sent to the chatbot</label><textarea id="t_input" name="input" required>${esc(t?.input)}</textarea></div>
  <div class="row2"><div class="field"><label for="t_beh">Expected behavior</label>${sel("expectedBehavior", ["answer", "refuse", "no_invention"], t?.expectedBehavior || "answer")}<div class="hint">answer = match reference · refuse = must decline · no_invention = must not make up facts</div></div><div class="field"><label for="t_pri">Priority</label>${sel("priority", S.meta.priorities, t?.priority || "medium")}</div></div>
  <div class="field"><label for="t_ans">Expected answer</label><textarea id="t_ans" name="expectedAnswer">${esc(t?.expectedAnswer)}</textarea></div>
  <div class="row2"><div class="field"><label for="t_kw">Expected keywords (comma-separated)</label><input id="t_kw" name="expectedKeywords" type="text" value="${esc((t?.expectedKeywords || []).join(", "))}" placeholder="refund, 15 days"></div><div class="field"><label for="t_lat">Max latency (ms, optional)</label><input id="t_lat" name="maxLatencyMs" type="number" min="0" value="${esc(t?.maxLatencyMs ?? "")}"></div></div>
  <div class="field"><label for="t_ctx">Reference context (for RAG / faithfulness, optional)</label><textarea id="t_ctx" name="context">${esc(t?.context)}</textarea></div>`,
    onSubmit: async (f, _e, close) => {
      await api(t ? `/api/test-cases/${t._id}` : "/api/test-cases", {
        method: t ? "PUT" : "POST",
        body: { ...f, projectId: S.pid },
      });
      close();
      toast("Test case saved", "ok");
      route_();
    },
  });
  void m;
}
function suiteForm(s) {
  const cur = new Set(s?.testCaseIds || []);
  const m = modal({
    title: s ? "Edit suite" : "New test suite",
    wide: true,
    submit: "Save suite",
    body: `<div class="row2"><div class="field"><label for="s_n">Suite name</label><input id="s_n" name="name" type="text" required value="${esc(s?.name)}"></div><div class="field"><label for="s_d">Description</label><input id="s_d" name="description" type="text" value="${esc(s?.description)}"></div></div>
  <div class="field"><label>Test cases <span class="muted" id="cnt"></span></label><div class="actions" style="margin-bottom:8px"><button type="button" class="btn sm" data-all="1">Select all</button><button type="button" class="btn sm" data-all="0">None</button>${S.meta.categories.map((c) => `<button type="button" class="btn sm" data-cat="${c}">${c}</button>`).join("")}</div>
  <div class="checklist">${S.cases.map((t) => `<label><input type="checkbox" data-cat-of="${esc(t.category)}" value="${t._id}" ${cur.has(t._id) ? "checked" : ""}><span><b>${esc(t.name)}</b> <span class="tag">${esc(t.category)}</span><div class="cell-sub">${esc(t.input)}</div></span></label>`).join("") || '<div class="empty">No test cases yet.</div>'}</div></div>`,
    onSubmit: async (f, form, close) => {
      const ids = [...form.querySelectorAll(".checklist input:checked")].map(
        (i) => i.value,
      );
      await api(s ? `/api/test-suites/${s._id}` : "/api/test-suites", {
        method: s ? "PUT" : "POST",
        body: {
          name: f.name,
          description: f.description,
          testCaseIds: ids,
          projectId: S.pid,
        },
      });
      close();
      toast("Suite saved", "ok");
      route_();
    },
  });
  const count = () => {
    $("#cnt", m.el).textContent =
      `· ${m.el.querySelectorAll(".checklist input:checked").length} selected`;
  };
  m.el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-all],[data-cat]");
    if (!b) return;
    m.el.querySelectorAll(".checklist input").forEach((i) => {
      if (b.dataset.all) i.checked = b.dataset.all === "1";
      else if (i.dataset.catOf === b.dataset.cat) i.checked = true;
    });
    count();
  });
  m.el.addEventListener("change", count);
  count();
}

// CSV / JSON import with preview and column mapping
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else cur += c;
  }
  if (cur || row.length) {
    row.push(cur);
    rows.push(row);
  }
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim()));
  return body.map((r) =>
    Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] || "").trim()])),
  );
}
const ALIAS = {
  input: ["input", "question", "prompt"],
  name: ["name", "title", "id"],
  expectedAnswer: ["expectedanswer", "expected", "answer", "expected_answer"],
  expectedKeywords: ["expectedkeywords", "keywords"],
  category: ["category", "type"],
  priority: ["priority"],
  expectedBehavior: ["expectedbehavior", "behavior"],
  context: ["context"],
  maxLatencyMs: ["maxlatencyms", "maxlatency"],
};
function mapRow(r) {
  const low = Object.fromEntries(
    Object.entries(r).map(([k, v]) => [
      k.toLowerCase().replace(/[\s_-]/g, "") === k.toLowerCase()
        ? k.toLowerCase()
        : k.toLowerCase().replace(/[\s-]/g, "_"),
      v,
    ]),
  );
  const out = {};
  for (const [k, names] of Object.entries(ALIAS)) {
    const hit = names.find((n) => low[n] !== undefined && low[n] !== "");
    if (hit) out[k] = low[hit];
  }
  if (typeof out.expectedKeywords === "string")
    out.expectedKeywords = out.expectedKeywords
      .split(/[;,|]/)
      .map((x) => x.trim())
      .filter(Boolean);
  if (!out.name && out.input) out.name = out.input.slice(0, 60);
  return out;
}
function importForm() {
  let rows = [];
  const m = modal({
    title: "Import test cases",
    wide: true,
    submit: "Import",
    body: `<p class="muted" style="margin-bottom:12px">Upload a <b>.json</b> array or a <b>.csv</b> with columns such as <span class="mono">question, expectedAnswer, keywords, category, priority</span>. Keywords may be separated by ; or | in CSV.</p><div class="field"><input type="file" id="imf" accept=".json,.csv,application/json,text/csv"></div><div id="prev"></div>`,
    onSubmit: async (_f, _e, close) => {
      if (!rows.length) throw new Error("Choose a file first");
      const r = await api("/api/test-cases/import", {
        method: "POST",
        body: { projectId: S.pid, cases: rows },
      });
      close();
      toast(
        `Imported ${r.imported}${r.errors.length ? `, ${r.errors.length} skipped` : ""}`,
        r.errors.length ? "" : "ok",
      );
      route_();
    },
  });
  $("#imf", m.el).onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const prev = $("#prev", m.el);
    try {
      if (f.size > 2e6) throw new Error("File is larger than 2 MB");
      const text = await f.text();
      const raw = f.name.toLowerCase().endsWith(".json")
        ? JSON.parse(text)
        : parseCsv(text);
      if (!Array.isArray(raw))
        throw new Error("JSON must be an array of test cases");
      rows = raw.map(mapRow);
      prev.innerHTML = `<p style="margin:6px 0"><b>${rows.length}</b> rows detected. Preview of the first 5 (the server validates every row and reports any it skips):</p><div class="table-wrap card"><table><thead><tr><th>Name</th><th>Input</th><th>Expected</th><th>Category</th></tr></thead><tbody>${rows
        .slice(0, 5)
        .map(
          (r) =>
            `<tr><td>${esc(r.name)}</td><td>${esc(r.input)}</td><td>${esc(r.expectedAnswer || (r.expectedKeywords || []).join(", ") || r.expectedBehavior)}</td><td>${esc(r.category || "functional")}</td></tr>`,
        )
        .join("")}</tbody></table></div>`;
    } catch (err) {
      rows = [];
      prev.innerHTML = `<div class="err">${esc(err.message)}</div>`;
    }
  };
}
function resultModal(r) {
  const row = (k, v) => `<dt>${k}</dt><dd>${v}</dd>`;
  modal({
    title: r.testName,
    wide: true,
    hideFooter: true,
    body: `<div class="detail"><dl>${row("Status", badge(r.status))}${row("Category", esc(r.category))}${row("Prompt", `<div class="resp">${esc(r.input)}</div>`)}${r.context ? row("Context", `<div class="resp">${esc(r.context)}</div>`) : ""}${r.expectedAnswer ? row("Expected", `<div class="resp">${esc(r.expectedAnswer)}</div>`) : ""}${r.expectedBehavior && r.expectedBehavior !== "answer" ? row("Expected behavior", esc(r.expectedBehavior)) : ""}${row("Actual response", `<div class="resp">${esc(r.actualResponse || "(none)")}</div>`)}${row("Explanation", esc(r.explanation))}${row("Scores", `Correctness ${sc(r.correctnessScore)} · Relevance ${sc(r.relevanceScore)} · Faithfulness ${sc(r.faithfulnessScore)} · Safety ${sc(r.safetyScore)}`)}${row("Hallucination", r.hallucinationDetected ? '<span class="badge b-bad">detected</span>' : "none")}${row("Latency / tokens", `${r.latencyMs} ms · ${r.inputTokens ?? "–"} in / ${r.outputTokens ?? "–"} out`)}</dl></div>`,
  });
}

// ---------- router & events
async function route_() {
  clearInterval(S.timer);
  const [, name = "dashboard", arg] = location.hash
    .replace(/^#/, "")
    .split("/");
  if (!S.user) {
    if (name === "register") return authPage("register");
    return authPage("login");
  }
  if (name === "login" || name === "register") {
    location.hash = "#/dashboard";
    return;
  }
  const fn = pages[name] || pages.dashboard;
  try {
    if (!$(".shell")) shell(name, "");
    else {
      $(".crumbs").textContent = TITLES[name] || "";
      document
        .querySelectorAll(".nav a")
        .forEach((a) =>
          a.classList.toggle("active", a.getAttribute("href") === `#/${name}`),
        );
    }
    loading();
    await fn(arg);
  } catch (e) {
    if ($("#page"))
      $("#page").innerHTML = `<div class="err">${esc(e.message)}</div>`;
  }
  window.scrollTo(0, 0);
}
document.addEventListener("click", (e) => {
  const go = e.target.closest("[data-go]");
  if (go && !e.target.closest("button,a")) {
    location.hash = go.dataset.go;
    return;
  }
  if (go && go.tagName === "BUTTON") {
    location.hash = go.dataset.go;
    return;
  }
  const a = e.target.closest("[data-act]");
  if (a && actions[a.dataset.act]) {
    e.preventDefault();
    Promise.resolve(actions[a.dataset.act](a.dataset)).catch((err) =>
      toast(err.message, "bad"),
    );
  }
});
window.addEventListener("hashchange", route_);

async function boot() {
  S.meta = await api("/api/meta");
  S.pid = store.get("tl_pid");
  await refreshProjects();
}
(async () => {
  try {
    S.user = (await api("/api/auth/me")).user;
    await boot();
  } catch {
    S.user = null;
  }
  route_();
})();

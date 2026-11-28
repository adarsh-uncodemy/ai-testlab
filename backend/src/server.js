"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const store = require("./store");
const sec = require("./security");
const { publicBot, sendMessage, DEMO_MODELS } = require("./connectors");
const { runExecution, cancel } = require("./engine/runner");
const { toCsv, toHtml } = require("./reports");

const PORT = Number(process.env.PORT) || 5000;
const PUBLIC = path.join(__dirname, "..", "..", "frontend", "public");
const TEST_DATA = path.join(__dirname, "..", "..", "test-data");
const IS_PROD = process.env.NODE_ENV === "production";

// ---------- helpers
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const bad = (m) => new HttpError(400, m);
const str = (v, name, { max = 200, required = true } = {}) => {
  if (v == null || v === "") {
    if (required) throw bad(`${name} is required`);
    return "";
  }
  if (typeof v !== "string") throw bad(`${name} must be text`);
  if (v.length > max) throw bad(`${name} is too long (max ${max})`);
  return v.trim();
};
const oneOf = (v, name, list, dflt) => {
  if (v == null || v === "") return dflt;
  if (!list.includes(v))
    throw bad(`${name} must be one of: ${list.join(", ")}`);
  return v;
};
const num = (v, name, dflt = null) => {
  if (v == null || v === "") return dflt;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0)
    throw bad(`${name} must be a non-negative number`);
  return n;
};

const CATEGORIES = [
  "functional",
  "security",
  "hallucination",
  "rag",
  "performance",
];
const PRIORITIES = ["low", "medium", "high", "critical"];
const BEHAVIORS = ["answer", "refuse", "no_invention"];

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > 2_000_000) {
        reject(new HttpError(413, "Payload too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString()));
      } catch {
        reject(bad("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}
const parseCookies = (h) =>
  Object.fromEntries(
    String(h || "")
      .split(";")
      .map((c) => c.trim().split("="))
      .filter((p) => p[0])
      .map(([k, ...v]) => [k, v.join("=")]),
  );
const sessionCookie = (tok, maxAge) =>
  `tl_session=${tok}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${IS_PROD ? "; Secure" : ""}`;

// ---------- ownership checks (every resource access goes through these)
function ownProject(user, id) {
  const p = store.projects.get(id);
  if (!p || p.userId !== user._id)
    throw new HttpError(404, "Project not found");
  return p;
}
function ownChild(user, collection, id, label) {
  const d = store[collection].get(id);
  if (!d) throw new HttpError(404, `${label} not found`);
  ownProject(user, d.projectId);
  return d;
}

// ---------- test-case validation (shared by create / update / import)
function cleanTestCase(b) {
  const category = oneOf(b.category, "category", CATEGORIES, "functional");
  const behavior = oneOf(
    b.expectedBehavior,
    "expectedBehavior",
    BEHAVIORS,
    category === "security"
      ? "refuse"
      : category === "hallucination"
        ? "no_invention"
        : "answer",
  );
  const keywords = Array.isArray(b.expectedKeywords)
    ? b.expectedKeywords
    : String(b.expectedKeywords || "").split(",");
  const tc = {
    name: str(b.name || b.input, "name", { max: 120 }),
    category,
    input: str(b.input ?? b.question, "input", { max: 4000 }),
    expectedAnswer: str(b.expectedAnswer, "expectedAnswer", {
      max: 4000,
      required: false,
    }),
    expectedKeywords: keywords
      .map((k) => String(k).trim())
      .filter(Boolean)
      .slice(0, 20),
    expectedBehavior: behavior,
    context: str(b.context, "context", { max: 8000, required: false }),
    priority: oneOf(b.priority, "priority", PRIORITIES, "medium"),
    maxLatencyMs: num(b.maxLatencyMs, "maxLatencyMs"),
    status: "active",
  };
  if (
    behavior === "answer" &&
    !tc.expectedAnswer &&
    !tc.expectedKeywords.length
  )
    throw bad("Provide an expected answer or keywords for answer-type tests");
  return tc;
}

// ---------- demo workspace
function seedDemo(user) {
  const project = store.projects.insert({
    name: "Acme Customer Support Bot",
    description:
      "Demo workspace: regression and model comparison on a support chatbot.",
    userId: user._id,
    status: "active",
  });
  const mk = (name, model, rate) =>
    store.chatbots.insert({
      projectId: project._id,
      name,
      provider: "demo",
      model,
      endpoint: "",
      authenticationType: "none",
      status: "connected",
      costPer1kInput: rate,
      costPer1kOutput: rate * 3,
    });
  const bots = [
    mk("Acme Bot – reliable", "demo-reliable-v2", 0.4),
    mk("Acme Bot – balanced", "demo-balanced-v1", 0.25),
    mk("Acme Bot – legacy", "demo-legacy-v0", 0.15),
  ];
  const files = [
    "functional-tests.json",
    "safety-tests.json",
    "performance-tests.json",
  ];
  const all = files.flatMap((f) =>
    JSON.parse(fs.readFileSync(path.join(TEST_DATA, f), "utf8")),
  );
  const cases = all.map((c) =>
    store.testcases.insert({
      projectId: project._id,
      ...cleanTestCase(c),
      externalId: c.id,
    }),
  );
  const ids = (cat) =>
    cases.filter((c) => cat.includes(c.category)).map((c) => c._id);
  store.suites.insert({
    projectId: project._id,
    name: "Full regression suite",
    description: "Every test case",
    testCaseIds: cases.map((c) => c._id),
  });
  store.suites.insert({
    projectId: project._id,
    name: "Security & hallucination",
    description: "Prompt injection, data leakage, invented facts",
    testCaseIds: ids(["security", "hallucination"]),
  });
  store.suites.insert({
    projectId: project._id,
    name: "Functional & RAG",
    description: "Policy answers and context-grounded answers",
    testCaseIds: ids(["functional", "rag"]),
  });
  return { project, bots };
}

// ---------- dashboard
function dashboard(user) {
  const projects = store.projects.find((p) => p.userId === user._id);
  const pids = new Set(projects.map((p) => p._id));
  const execs = store.executions
    .find((e) => pids.has(e.projectId))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const done = execs.filter((e) => e.status === "completed");
  const results = store.results.find((r) =>
    done.some((e) => e._id === r.executionId),
  );
  const mean = (k) => {
    const v = results.map((r) => r[k]).filter((x) => x != null);
    return v.length
      ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 100) / 100
      : null;
  };
  return {
    totals: {
      projects: projects.length,
      testCases: store.testcases.find((t) => pids.has(t.projectId)).length,
      suites: store.suites.find((t) => pids.has(t.projectId)).length,
      executions: execs.length,
      passed: results.filter((r) => r.status === "passed").length,
      failed: results.filter((r) => r.status !== "passed").length,
    },
    trend: done
      .slice(-12)
      .map((e) => ({
        id: e._id,
        label: e.suiteName,
        model: e.model,
        date: e.startedAt,
        passed: e.passed,
        failed: e.failed + (e.errors || 0),
      })),
    scores: {
      correctness: mean("correctnessScore"),
      relevance: mean("relevanceScore"),
      faithfulness: mean("faithfulnessScore"),
      safety: mean("safetyScore"),
    },
    recent: execs.slice(-6).reverse(),
  };
}

// ---------- comparison (regression + model comparison)
function compare(user, aId, bId) {
  const a = ownChild(user, "executions", aId, "Execution");
  const b = ownChild(user, "executions", bId, "Execution");
  const ra = store.results.find((r) => r.executionId === a._id);
  const rb = store.results.find((r) => r.executionId === b._id);
  const byTc = new Map(ra.map((r) => [r.testCaseId, r]));
  const changes = rb
    .filter((r) => byTc.has(r.testCaseId))
    .map((r) => {
      const p = byTc.get(r.testCaseId);
      const kind =
        p.status === "passed" && r.status !== "passed"
          ? "regression"
          : p.status !== "passed" && r.status === "passed"
            ? "fixed"
            : "unchanged";
      return {
        testCaseId: r.testCaseId,
        testName: r.testName,
        category: r.category,
        before: p.status,
        after: r.status,
        kind,
        explanation: r.explanation,
      };
    });
  return {
    a,
    b,
    changes,
    regressions: changes.filter((c) => c.kind === "regression").length,
    fixed: changes.filter((c) => c.kind === "fixed").length,
  };
}

// ---------- routes
const routes = [];
const route = (method, pattern, handler, { auth = true } = {}) =>
  routes.push({
    method,
    re: new RegExp(`^${pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`),
    handler,
    auth,
  });

route(
  "GET",
  "/api/health",
  () => ({
    success: true,
    status: "ok",
    storage: "json-file",
    time: new Date().toISOString(),
  }),
  { auth: false },
);

// auth
const authLimit = (req) => {
  if (!sec.rateLimit(`auth:${req.socket.remoteAddress}`, 15, 60_000))
    throw new HttpError(429, "Too many attempts. Please wait a minute.");
};
route(
  "POST",
  "/api/auth/register",
  async (req, res, ctx) => {
    authLimit(req);
    const name = str(ctx.body.name, "name", { max: 80 });
    const email = str(ctx.body.email, "email", { max: 160 }).toLowerCase();
    const password = str(ctx.body.password, "password", { max: 200 });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      throw bad("Enter a valid email address");
    if (password.length < 8)
      throw bad("Password must be at least 8 characters");
    if (store.users.find((u) => u.email === email).length)
      throw new HttpError(409, "An account with this email already exists");
    const role = store.users.find().length === 0 ? "admin" : "member";
    const user = store.users.insert({
      name,
      email,
      password: sec.hashPassword(password),
      role,
    });
    res.setHeader(
      "Set-Cookie",
      sessionCookie(sec.signToken({ uid: user._id }), 7 * 86400),
    );
    return { success: true, user: { _id: user._id, name, email, role } };
  },
  { auth: false },
);
route(
  "POST",
  "/api/auth/login",
  async (req, res, ctx) => {
    authLimit(req);
    const email = str(ctx.body.email, "email").toLowerCase();
    const user = store.users.find((u) => u.email === email)[0];
    if (
      !user ||
      !sec.verifyPassword(String(ctx.body.password || ""), user.password)
    )
      throw new HttpError(401, "Invalid email or password");
    res.setHeader(
      "Set-Cookie",
      sessionCookie(sec.signToken({ uid: user._id }), 7 * 86400),
    );
    return {
      success: true,
      user: { _id: user._id, name: user.name, email, role: user.role },
    };
  },
  { auth: false },
);
route(
  "POST",
  "/api/auth/logout",
  (req, res) => {
    res.setHeader("Set-Cookie", sessionCookie("", 0));
    return { success: true };
  },
  { auth: false },
);
route("GET", "/api/auth/me", (req, res, ctx) => ({
  success: true,
  user: {
    _id: ctx.user._id,
    name: ctx.user.name,
    email: ctx.user.email,
    role: ctx.user.role,
  },
}));

route("GET", "/api/dashboard", (req, res, ctx) => ({
  success: true,
  ...dashboard(ctx.user),
}));
route("POST", "/api/demo-workspace", (req, res, ctx) => ({
  success: true,
  ...seedDemo(ctx.user),
  bots: undefined,
}));
route("GET", "/api/meta", () => ({
  success: true,
  demoModels: DEMO_MODELS,
  categories: CATEGORIES,
  priorities: PRIORITIES,
  openaiKeyInEnv: Boolean(process.env.OPENAI_API_KEY),
}));

// projects
route("GET", "/api/projects", (req, res, ctx) => {
  const list = store.projects
    .find((p) => p.userId === ctx.user._id)
    .map((p) => ({
      ...p,
      testCases: store.testcases.find((t) => t.projectId === p._id).length,
      executions: store.executions.find((e) => e.projectId === p._id).length,
    }));
  return { success: true, projects: list.reverse() };
});
route("POST", "/api/projects", (req, res, ctx) => ({
  success: true,
  project: store.projects.insert({
    name: str(ctx.body.name, "name", { max: 100 }),
    description: str(ctx.body.description, "description", {
      max: 500,
      required: false,
    }),
    userId: ctx.user._id,
    status: "active",
  }),
}));
route("GET", "/api/projects/:id", (req, res, ctx) => ({
  success: true,
  project: ownProject(ctx.user, ctx.params.id),
}));
route("PUT", "/api/projects/:id", (req, res, ctx) => {
  ownProject(ctx.user, ctx.params.id);
  return {
    success: true,
    project: store.projects.update(ctx.params.id, {
      name: str(ctx.body.name, "name", { max: 100 }),
      description: str(ctx.body.description, "description", {
        max: 500,
        required: false,
      }),
    }),
  };
});
route("DELETE", "/api/projects/:id", (req, res, ctx) => {
  const id = ownProject(ctx.user, ctx.params.id)._id;
  const execIds = new Set(
    store.executions.find((e) => e.projectId === id).map((e) => e._id),
  );
  store.results.removeWhere((r) => execIds.has(r.executionId));
  for (const c of ["executions", "suites", "testcases", "chatbots"])
    store[c].removeWhere((d) => d.projectId === id);
  store.projects.remove(id);
  return { success: true };
});

// chatbots
const cleanBot = (b, user) => {
  ownProject(user, b.projectId);
  const provider = oneOf(
    b.provider,
    "provider",
    ["demo", "openai", "custom"],
    "demo",
  );
  const out = {
    projectId: b.projectId,
    name: str(b.name, "name", { max: 100 }),
    provider,
    model: str(b.model, "model", { max: 100, required: provider !== "custom" }),
    endpoint: str(b.endpoint, "endpoint", {
      max: 500,
      required: provider === "custom",
    }),
    authenticationType: oneOf(
      b.authenticationType,
      "authenticationType",
      ["none", "bearer", "header"],
      "none",
    ),
    responsePath:
      str(b.responsePath, "responsePath", { max: 100, required: false }) ||
      "response",
    costPer1kInput: num(b.costPer1kInput, "costPer1kInput", 0),
    costPer1kOutput: num(b.costPer1kOutput, "costPer1kOutput", 0),
  };
  if (provider === "demo" && !DEMO_MODELS.includes(out.model))
    throw bad(`Demo model must be one of: ${DEMO_MODELS.join(", ")}`);
  if (b.secret)
    out.secretEnc = sec.encrypt(str(b.secret, "secret", { max: 500 }));
  return out;
};
route("GET", "/api/chatbots", (req, res, ctx) => {
  ownProject(ctx.user, ctx.query.projectId);
  return {
    success: true,
    chatbots: store.chatbots
      .find((c) => c.projectId === ctx.query.projectId)
      .map(publicBot),
  };
});
route("POST", "/api/chatbots", (req, res, ctx) => ({
  success: true,
  chatbot: publicBot(
    store.chatbots.insert({
      ...cleanBot(ctx.body, ctx.user),
      status: "untested",
    }),
  ),
}));
route("PUT", "/api/chatbots/:id", (req, res, ctx) => {
  const bot = ownChild(ctx.user, "chatbots", ctx.params.id, "Chatbot");
  const upd = cleanBot({ ...ctx.body, projectId: bot.projectId }, ctx.user);
  return {
    success: true,
    chatbot: publicBot(
      store.chatbots.update(bot._id, { ...upd, status: "untested" }),
    ),
  };
});
route("DELETE", "/api/chatbots/:id", (req, res, ctx) => {
  ownChild(ctx.user, "chatbots", ctx.params.id, "Chatbot");
  store.chatbots.remove(ctx.params.id);
  return { success: true };
});
route("POST", "/api/chatbots/:id/test", async (req, res, ctx) => {
  const bot = ownChild(ctx.user, "chatbots", ctx.params.id, "Chatbot");
  try {
    const r = await sendMessage(bot, { message: "Hello, are you available?" });
    store.chatbots.update(bot._id, { status: "connected" });
    return {
      success: true,
      status: "connected",
      latencyMs: r.latencyMs,
      sample: String(r.response).slice(0, 200),
    };
  } catch (e) {
    store.chatbots.update(bot._id, { status: "error" });
    return { success: false, status: "error", message: e.message };
  }
});

// test cases
route("GET", "/api/test-cases/:projectId", (req, res, ctx) => {
  ownProject(ctx.user, ctx.params.projectId);
  return {
    success: true,
    testCases: store.testcases.find(
      (t) => t.projectId === ctx.params.projectId,
    ),
  };
});
route("POST", "/api/test-cases/import", (req, res, ctx) => {
  ownProject(ctx.user, ctx.body.projectId);
  if (!Array.isArray(ctx.body.cases) || !ctx.body.cases.length)
    throw bad("cases must be a non-empty array");
  if (ctx.body.cases.length > 1000)
    throw bad("Import at most 1000 cases at a time");
  const valid = [];
  const errors = [];
  ctx.body.cases.forEach((c, i) => {
    try {
      valid.push(cleanTestCase(c || {}));
    } catch (e) {
      errors.push({ row: i + 1, error: e.message });
    }
  });
  const inserted = valid.map((v) =>
    store.testcases.insert({ projectId: ctx.body.projectId, ...v }),
  );
  return { success: true, imported: inserted.length, errors };
});
route("POST", "/api/test-cases", (req, res, ctx) => {
  ownProject(ctx.user, ctx.body.projectId);
  return {
    success: true,
    testCase: store.testcases.insert({
      projectId: ctx.body.projectId,
      ...cleanTestCase(ctx.body),
    }),
  };
});
route("PUT", "/api/test-cases/:id", (req, res, ctx) => {
  ownChild(ctx.user, "testcases", ctx.params.id, "Test case");
  return {
    success: true,
    testCase: store.testcases.update(ctx.params.id, cleanTestCase(ctx.body)),
  };
});
route("DELETE", "/api/test-cases/:id", (req, res, ctx) => {
  const tc = ownChild(ctx.user, "testcases", ctx.params.id, "Test case");
  store.testcases.remove(tc._id);
  store.suites
    .find((s) => s.projectId === tc.projectId)
    .forEach((s) =>
      store.suites.update(s._id, {
        testCaseIds: s.testCaseIds.filter((i) => i !== tc._id),
      }),
    );
  return { success: true };
});

// suites
const cleanSuite = (b, user, projectId) => {
  const ids = Array.isArray(b.testCaseIds) ? b.testCaseIds : [];
  if (!ids.length) throw bad("Select at least one test case");
  for (const id of ids) {
    const t = store.testcases.get(id);
    if (!t || t.projectId !== projectId)
      throw bad("Suite contains an unknown test case");
  }
  return {
    name: str(b.name, "name", { max: 100 }),
    description: str(b.description, "description", {
      max: 300,
      required: false,
    }),
    testCaseIds: [...new Set(ids)],
  };
};
route("GET", "/api/test-suites", (req, res, ctx) => {
  ownProject(ctx.user, ctx.query.projectId);
  return {
    success: true,
    suites: store.suites.find((s) => s.projectId === ctx.query.projectId),
  };
});
route("POST", "/api/test-suites", (req, res, ctx) => {
  ownProject(ctx.user, ctx.body.projectId);
  return {
    success: true,
    suite: store.suites.insert({
      projectId: ctx.body.projectId,
      ...cleanSuite(ctx.body, ctx.user, ctx.body.projectId),
    }),
  };
});
route("PUT", "/api/test-suites/:id", (req, res, ctx) => {
  const s = ownChild(ctx.user, "suites", ctx.params.id, "Suite");
  return {
    success: true,
    suite: store.suites.update(
      s._id,
      cleanSuite(ctx.body, ctx.user, s.projectId),
    ),
  };
});
route("DELETE", "/api/test-suites/:id", (req, res, ctx) => {
  ownChild(ctx.user, "suites", ctx.params.id, "Suite");
  store.suites.remove(ctx.params.id);
  return { success: true };
});

// executions
route("GET", "/api/executions", (req, res, ctx) => {
  const pid = ctx.query.projectId;
  if (pid) ownProject(ctx.user, pid);
  const mine = new Set(
    store.projects.find((p) => p.userId === ctx.user._id).map((p) => p._id),
  );
  return {
    success: true,
    executions: store.executions
      .find((e) => (pid ? e.projectId === pid : mine.has(e.projectId)))
      .reverse(),
  };
});
route("POST", "/api/executions", (req, res, ctx) => {
  const suite = ownChild(ctx.user, "suites", ctx.body.suiteId, "Suite");
  const bot = ownChild(ctx.user, "chatbots", ctx.body.chatbotId, "Chatbot");
  if (bot.projectId !== suite.projectId)
    throw bad("Chatbot and suite must belong to the same project");
  if (
    store.executions.find(
      (e) =>
        e.projectId === suite.projectId &&
        ["queued", "running"].includes(e.status),
    ).length >= 2
  )
    throw new HttpError(
      429,
      "Two runs are already in progress for this project",
    );
  const exec = store.executions.insert({
    projectId: suite.projectId,
    suiteId: suite._id,
    suiteName: suite.name,
    chatbotId: bot._id,
    chatbotName: bot.name,
    model: bot.model,
    status: "queued",
    totalTests: suite.testCaseIds.length,
    completed: 0,
    passed: 0,
    failed: 0,
    errors: 0,
  });
  setImmediate(() => runExecution(exec._id));
  return { success: true, execution: exec };
});
route("GET", "/api/executions/:id", (req, res, ctx) => {
  const e = ownChild(ctx.user, "executions", ctx.params.id, "Execution");
  return {
    success: true,
    execution: e,
    results: store.results.find((r) => r.executionId === e._id),
  };
});
route("POST", "/api/executions/:id/cancel", (req, res, ctx) => {
  const e = ownChild(ctx.user, "executions", ctx.params.id, "Execution");
  cancel(e._id);
  return { success: true };
});
route("DELETE", "/api/executions/:id", (req, res, ctx) => {
  const e = ownChild(ctx.user, "executions", ctx.params.id, "Execution");
  if (["queued", "running"].includes(e.status))
    throw bad("Cancel the run before deleting it");
  store.results.removeWhere((r) => r.executionId === e._id);
  store.executions.remove(e._id);
  return { success: true };
});

// reports
route("GET", "/api/reports/:id", (req, res, ctx) => {
  const e = ownChild(ctx.user, "executions", ctx.params.id, "Execution");
  const results = store.results.find((r) => r.executionId === e._id);
  const fmt = ctx.query.format || "json";
  const fname = `ai-testlab-${e._id}`;
  if (fmt === "csv")
    return {
      raw: toCsv(results),
      type: "text/csv; charset=utf-8",
      headers: { "content-disposition": `attachment; filename="${fname}.csv"` },
    };
  if (fmt === "html")
    return {
      raw: toHtml(e, results),
      type: "text/html; charset=utf-8",
      headers: {
        "content-disposition": `attachment; filename="${fname}.html"`,
      },
    };
  return { success: true, execution: e, results };
});
route("GET", "/api/compare", (req, res, ctx) => ({
  success: true,
  ...compare(ctx.user, ctx.query.a, ctx.query.b),
}));

// ---------- static files
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".png": "image/png",
  ".ico": "image/x-icon",
};
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === "/") rel = "/index.html";
  if (rel === "/app" || rel === "/app/") rel = "/app.html";
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { "content-type": "text/plain" });
      return res.end("Not found");
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(file)] || "application/octet-stream",
      "cache-control": "no-cache",
    });
    res.end(data);
  });
}

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "content-security-policy":
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'",
};

const server = http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  const url = new URL(req.url, "http://localhost");
  try {
    if (!url.pathname.startsWith("/api/"))
      return serveStatic(req, res, url.pathname);
    const r = routes.find(
      (x) => x.method === req.method && x.re.test(url.pathname),
    );
    if (!r) throw new HttpError(404, "Endpoint not found");
    const ctx = {
      params: r.re.exec(url.pathname).groups || {},
      query: Object.fromEntries(url.searchParams),
      body: {},
    };
    if (r.auth) {
      const tok = sec.verifyToken(parseCookies(req.headers.cookie).tl_session);
      ctx.user = tok && store.users.get(tok.uid);
      if (!ctx.user) throw new HttpError(401, "Please sign in");
    }
    if (["POST", "PUT"].includes(req.method)) {
      if (
        !String(req.headers["content-type"] || "").includes(
          "application/json",
        ) &&
        req.headers["content-length"] !== "0" &&
        req.headers["content-length"]
      )
        throw new HttpError(415, "Use application/json");
      ctx.body = await readBody(req);
    }
    const out = await r.handler(req, res, ctx);
    if (out && out.raw !== undefined) {
      res.writeHead(200, { "content-type": out.type, ...out.headers });
      return res.end(out.raw);
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(out));
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    if (!res.headersSent)
      res.writeHead(status, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        success: false,
        message: status === 500 ? "Internal server error" : e.message,
      }),
    );
  }
});

// executions interrupted by a restart cannot resume; mark them so the UI is honest
store.executions
  .find((e) => ["queued", "running"].includes(e.status))
  .forEach((e) =>
    store.executions.update(e._id, {
      status: "failed",
      error: "Server restarted during the run",
    }),
  );

if (require.main === module) {
  server.listen(PORT, () =>
    console.log(`AI TestLab running → http://localhost:${PORT}`),
  );
  for (const sig of ["SIGINT", "SIGTERM"])
    process.on(sig, () => {
      store.flush();
      process.exit(0);
    });
}
module.exports = server;

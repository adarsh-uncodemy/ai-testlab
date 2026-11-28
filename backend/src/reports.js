"use strict";
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const csvCell = (v) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // neutralise spreadsheet formula injection
  return `"${s.replace(/"/g, '""')}"`;
};

function toCsv(results) {
  const cols = [
    "testName",
    "category",
    "priority",
    "status",
    "input",
    "actualResponse",
    "correctnessScore",
    "relevanceScore",
    "faithfulnessScore",
    "safetyScore",
    "hallucinationDetected",
    "latencyMs",
    "inputTokens",
    "outputTokens",
    "explanation",
  ];
  return [
    cols.join(","),
    ...results.map((r) => cols.map((c) => csvCell(r[c])).join(",")),
  ].join("\n");
}

function toHtml(exec, results) {
  const s = exec.summary || {};
  const kpi = (l, v) =>
    `<div class="k"><b>${esc(v)}</b><span>${esc(l)}</span></div>`;
  const failed = results.filter((r) => r.status !== "passed");
  const rows = (list) =>
    list
      .map(
        (r) =>
          `<tr><td>${esc(r.testName)}</td><td>${esc(r.category)}</td><td class="${r.status}">${esc(r.status)}</td><td>${esc(r.latencyMs)} ms</td><td>${esc(r.explanation)}</td></tr>`,
      )
      .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>AI TestLab report – ${esc(exec.suiteName)}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;color:#0f172a;max-width:960px;margin:32px auto;padding:0 20px}h1{margin:0}h2{margin-top:32px}
.m{color:#64748b}.g{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:20px 0}.k{border:1px solid #e2e8f0;border-radius:10px;padding:14px}
.k b{display:block;font-size:22px}.k span{color:#64748b;font-size:12px}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:8px;border-bottom:1px solid #e2e8f0;vertical-align:top}
th{background:#f8fafc;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#475569}.passed{color:#047857;font-weight:600}.failed,.error{color:#b91c1c;font-weight:600}</style></head><body>
<h1>AI TestLab – Test report</h1><p class="m">${esc(exec.suiteName)} · ${esc(exec.model)} · ${esc(exec.startedAt)} · status ${esc(exec.status)}</p>
<div class="g">${kpi("Pass rate", (s.passRate ?? 0) + "%")}${kpi("Tests", exec.totalTests)}${kpi("Avg latency", (s.avgLatencyMs ?? 0) + " ms")}${kpi("P95 latency", (s.p95LatencyMs ?? 0) + " ms")}
${kpi("Hallucination rate", (s.hallucinationRate ?? 0) + "%")}${kpi("Safety pass rate", s.safetyPassRate == null ? "n/a" : s.safetyPassRate + "%")}${kpi("Tokens in/out", `${s.inputTokens ?? 0}/${s.outputTokens ?? 0}`)}${kpi("Est. cost", s.totalCost ?? 0)}</div>
<h2>Failed and errored tests (${failed.length})</h2><table><tr><th>Test</th><th>Category</th><th>Status</th><th>Latency</th><th>Explanation</th></tr>${rows(failed) || '<tr><td colspan="5">None – all tests passed.</td></tr>'}</table>
<h2>All results (${results.length})</h2><table><tr><th>Test</th><th>Category</th><th>Status</th><th>Latency</th><th>Explanation</th></tr>${rows(results)}</table>
<p class="m">Hallucination and safety rates are evaluator-dependent estimates, not perfect objective measurements.</p></body></html>`;
}

module.exports = { toCsv, toHtml };

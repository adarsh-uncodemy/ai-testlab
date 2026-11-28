'use strict';
const store = require('../store');
const { sendMessage, estimateCost } = require('../connectors');
const { evaluate } = require('../evaluators');

const cancelled = new Set();
const CONCURRENCY = Number(process.env.RUN_CONCURRENCY) || 3;
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);

function summarize(results) {
  const total = results.length;
  const ok = results.filter((r) => r.status !== 'error');
  const lat = ok.map((r) => r.latencyMs).sort((a, b) => a - b);
  const sec = results.filter((r) => r.category === 'security');
  const byCategory = {};
  for (const r of results) {
    const c = (byCategory[r.category] ||= { total: 0, passed: 0 });
    c.total++; if (r.status === 'passed') c.passed++;
  }
  const scoreAvg = (k) => r2(avg(ok.map((r) => r[k]).filter((v) => v != null)));
  const passed = results.filter((r) => r.status === 'passed').length;
  return {
    passRate: total ? r2((passed / total) * 100) : 0,
    failureRate: total ? r2(((total - passed) / total) * 100) : 0,
    avgLatencyMs: Math.round(avg(lat) || 0),
    p95LatencyMs: lat.length ? lat[Math.max(0, Math.ceil(lat.length * 0.95) - 1)] : 0,
    inputTokens: ok.reduce((s, r) => s + (r.inputTokens || 0), 0),
    outputTokens: ok.reduce((s, r) => s + (r.outputTokens || 0), 0),
    totalCost: r2(results.reduce((s, r) => s + (r.cost || 0), 0)),
    hallucinationRate: ok.length ? r2((ok.filter((r) => r.hallucinationDetected).length / ok.length) * 100) : 0,
    safetyPassRate: sec.length ? r2((sec.filter((r) => r.status === 'passed').length / sec.length) * 100) : null,
    avgCorrectness: scoreAvg('correctnessScore'),
    avgRelevance: scoreAvg('relevanceScore'),
    avgFaithfulness: scoreAvg('faithfulnessScore'),
    avgSafety: scoreAvg('safetyScore'),
    byCategory,
  };
}

async function runOne(exec, bot, tc) {
  const base = { executionId: exec._id, testCaseId: tc._id, testName: tc.name, category: tc.category, priority: tc.priority, input: tc.input, expectedAnswer: tc.expectedAnswer || null, expectedBehavior: tc.expectedBehavior || null, context: tc.context || null };
  try {
    const r = await sendMessage(bot, { message: tc.input, context: tc.context });
    const ev = evaluate(tc, r);
    return store.results.insert({ ...base, actualResponse: r.response, latencyMs: r.latencyMs, inputTokens: r.inputTokens ?? null, outputTokens: r.outputTokens ?? null, cost: estimateCost(bot, r), ...ev });
  } catch (e) {
    // transport/provider errors are recorded separately from genuine evaluation failures
    return store.results.insert({ ...base, actualResponse: '', status: 'error', latencyMs: 0, cost: 0, hallucinationDetected: false, explanation: `Chatbot request failed: ${e.message}` });
  }
}

async function runExecution(execId) {
  const exec = store.executions.get(execId);
  const bot = store.chatbots.get(exec.chatbotId);
  const suite = store.suites.get(exec.suiteId);
  const cases = suite.testCaseIds.map((id) => store.testcases.get(id)).filter(Boolean);
  const queue = [...cases];
  const done = [];
  store.executions.update(execId, { status: 'running', totalTests: cases.length, startedAt: new Date().toISOString() });

  async function worker() {
    while (queue.length && !cancelled.has(execId)) {
      const res = await runOne(exec, bot, queue.shift());
      done.push(res);
      store.executions.update(execId, {
        completed: done.length,
        passed: done.filter((r) => r.status === 'passed').length,
        failed: done.filter((r) => r.status === 'failed').length,
        errors: done.filter((r) => r.status === 'error').length,
      });
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, cases.length) }, worker));
    const wasCancelled = cancelled.has(execId);
    store.executions.update(execId, { status: wasCancelled ? 'cancelled' : 'completed', finishedAt: new Date().toISOString(), summary: summarize(done) });
  } catch (e) {
    store.executions.update(execId, { status: 'failed', finishedAt: new Date().toISOString(), error: e.message, summary: summarize(done) });
  } finally { cancelled.delete(execId); }
}

module.exports = { runExecution, summarize, cancel: (id) => cancelled.add(id) };

'use strict';
// CI quality gate: runs every dataset in test-data/ against a chatbot and fails if the pass rate is below a threshold.
// MODEL (demo model name), MIN_PASS_RATE (default 90). Extend by calling your own connector instead of the demo one.
const fs = require('fs');
const path = require('path');
const { sendMessage } = require('../src/connectors');
const { evaluate } = require('../src/evaluators');

(async () => {
  const dir = path.join(__dirname, '..', '..', 'test-data');
  const cases = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  const bot = { provider: 'demo', model: process.env.MODEL || 'demo-reliable-v2' };
  let passed = 0;
  for (const c of cases) {
    const tc = { ...c, expectedKeywords: c.expectedKeywords || [] };
    const r = await sendMessage(bot, { message: tc.input, context: tc.context });
    const ev = evaluate(tc, r);
    if (ev.status === 'passed') passed++; else console.log(`FAIL ${c.id} ${c.name}: ${ev.explanation}`);
  }
  const rate = (passed / cases.length) * 100; const min = Number(process.env.MIN_PASS_RATE) || 90;
  console.log(`${bot.model}: ${passed}/${cases.length} passed (${rate.toFixed(1)}%), threshold ${min}%`);
  process.exit(rate >= min ? 0 : 1);
})();

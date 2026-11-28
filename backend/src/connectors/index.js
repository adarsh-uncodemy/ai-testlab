'use strict';
// Every adapter implements: sendMessage({ message, context }) -> { response, latencyMs, inputTokens?, outputTokens? }
const demo = require('./demo');
const { assertPublicUrl, decrypt } = require('../security');

const TIMEOUT_MS = Number(process.env.REQUEST_TIMEOUT_MS) || 30000;
const getPath = (obj, p) => String(p || 'response').split('.').reduce((o, k) => (o == null ? o : o[k]), obj);

async function httpJson(url, { headers, body }) {
  const u = await assertPublicUrl(url);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    // redirects are not followed, so a public host cannot bounce us to an internal one
    const res = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctrl.signal, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) throw new Error(`Endpoint redirected (${res.status}); redirects are not followed`);
    const text = (await res.text()).slice(0, 1_000_000);
    if (!res.ok) throw new Error(`Endpoint returned HTTP ${res.status}`);
    return JSON.parse(text);
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`Request timed out after ${TIMEOUT_MS} ms`);
    throw e;
  } finally { clearTimeout(t); }
}

function secretFor(bot) {
  if (bot.secretEnc) return decrypt(bot.secretEnc);
  return bot.provider === 'openai' ? process.env.OPENAI_API_KEY : '';
}

const adapters = {
  demo: async (bot, { message, context }) => demo.send({ model: bot.model, message, context }),

  openai: async (bot, { message, context }) => {
    const key = secretFor(bot);
    if (!key) throw new Error('No API key configured (set one on the chatbot or OPENAI_API_KEY)');
    const base = (bot.endpoint || 'https://api.openai.com/v1').replace(/\/$/, '');
    const messages = [];
    if (context) messages.push({ role: 'system', content: `Answer using only this context:\n${context}` });
    messages.push({ role: 'user', content: message });
    const j = await httpJson(`${base}/chat/completions`, { headers: { authorization: `Bearer ${key}` }, body: { model: bot.model, messages } });
    return { response: j.choices?.[0]?.message?.content ?? '', inputTokens: j.usage?.prompt_tokens, outputTokens: j.usage?.completion_tokens };
  },

  custom: async (bot, { message, context, conversationId }) => {
    if (!bot.endpoint) throw new Error('Custom chatbot needs an endpoint URL');
    const headers = {};
    const key = secretFor(bot);
    if (bot.authenticationType === 'bearer' && key) headers.authorization = `Bearer ${key}`;
    if (bot.authenticationType === 'header' && key) headers['x-api-key'] = key;
    const j = await httpJson(bot.endpoint, { headers, body: { message, context, conversationId } });
    const out = getPath(j, bot.responsePath);
    if (typeof out !== 'string') throw new Error(`No text found at response path "${bot.responsePath || 'response'}"`);
    return { response: out, inputTokens: j.usage?.inputTokens, outputTokens: j.usage?.outputTokens };
  },
};

async function sendMessage(bot, input) {
  const adapter = adapters[bot.provider];
  if (!adapter) throw new Error(`Unknown provider "${bot.provider}"`);
  const start = Date.now();
  const out = await adapter(bot, input);
  return { ...out, latencyMs: Date.now() - start };
}

// price per 1K tokens (user-configured; demo models are free)
function estimateCost(bot, r) {
  return ((r.inputTokens || 0) / 1000) * (bot.costPer1kInput || 0) + ((r.outputTokens || 0) / 1000) * (bot.costPer1kOutput || 0);
}

function publicBot(b) {
  const { secretEnc, ...rest } = b;
  return { ...rest, hasSecret: Boolean(secretEnc) };
}

module.exports = { sendMessage, estimateCost, publicBot, DEMO_MODELS: demo.MODELS };

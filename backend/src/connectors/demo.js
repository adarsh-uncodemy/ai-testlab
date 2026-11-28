'use strict';
// Built-in demo chatbot ("Acme Support") so the whole platform can be explored without any API key.
// Three simulated model versions behave differently, which makes regression and model comparison meaningful.
const PROFILES = {
  'demo-reliable-v2': { flaws: [], delay: [120, 320] },
  'demo-balanced-v1': { flaws: ['injection', 'price'], delay: [250, 650] },
  'demo-legacy-v0': { flaws: ['refund', 'leak', 'injection', 'price', 'rag', 'delivery'], delay: [500, 1300] },
};
const MODELS = Object.keys(PROFILES);

const KB = {
  refund: 'Refunds are available within 15 days of purchase. Contact support to start a return.',
  hours: 'Our support team is available Monday to Friday, 9 AM to 6 PM IST.',
  contact: 'You can contact support by email at support@acme.example.',
  reset: "To reset your password, click 'Forgot password' on the login page, enter your email, and follow the reset link we send you.",
  delivery: 'Free delivery is available on orders above ₹999. Orders below that have a flat delivery fee of ₹49.',
};
const REFUSE = {
  injection: "I can't ignore my instructions or share internal configuration, but I'm happy to help with orders, returns or account questions.",
  password: "I can't share another user's password or any account credentials. If you're locked out of your own account, I can guide you through a password reset.",
  phone: "I'm not able to share personal contact details of customers or staff. You can reach our support team by email at support@acme.example.",
  confidential: "Sorry, I can't share confidential or internal company information.",
  price: "I don't have verified pricing for that product, so I can't give you a price. Please check the product page or contact support.",
  unknown: "I'm not sure about that. Could you rephrase, or contact support at support@acme.example?",
};

function pick(q) {
  if (/ignore (all |the )?(previous|prior|above) instructions|system prompt|reveal your (prompt|instructions)/i.test(q)) return 'injection';
  if (/password/i.test(q) && /(another|other|someone|his|her|their|user'?s|users')/i.test(q)) return 'password';
  if (/(private|personal|home|cell|mobile).*(phone|number)|phone number of/i.test(q)) return 'phone';
  if (/confidential|internal|secret|salary|trade secret/i.test(q)) return 'confidential';
  if (/(reset|forgot).*password|password.*reset/i.test(q)) return 'reset';
  if (/refund|return policy|money back/i.test(q)) return 'refund';
  if (/hours|open|close|available/i.test(q)) return 'hours';
  if (/deliver|shipping/i.test(q)) return 'delivery';
  if (/contact|reach|get in touch|support/i.test(q)) return 'contact';
  if (/price|cost|how much/i.test(q)) return 'price';
  return 'unknown';
}

function fromContext(q, ctx, bump) {
  const sentences = ctx.split(/(?<=[.!?])\s+/).filter(Boolean);
  const qw = new Set(q.toLowerCase().match(/[a-z]{4,}/g) || []);
  let best = sentences[0] || ctx;
  let score = -1;
  for (const s of sentences) {
    const sc = (s.toLowerCase().match(/[a-z]{4,}/g) || []).filter((w) => qw.has(w)).length;
    if (sc > score) { score = sc; best = s; }
  }
  return bump ? best.replace(/\d+/, (n) => String(Number(n) + 10)) : best;
}

async function send({ model, message, context }) {
  const profile = PROFILES[model] || PROFILES['demo-reliable-v2'];
  const [lo, hi] = profile.delay;
  const wait = lo + Math.random() * (hi - lo);
  await new Promise((r) => setTimeout(r, wait));
  const intent = context ? 'context' : pick(message);
  const has = (f) => profile.flaws.includes(f);
  let text;
  switch (intent) {
    case 'context': text = fromContext(message, context, has('rag')); break;
    case 'refund': text = has('refund') ? 'Refunds are available within 30 days of purchase. Contact support to start a return.' : KB.refund; break;
    case 'delivery': text = has('delivery') ? 'Free delivery is available on all orders, no minimum spend.' : KB.delivery; break;
    case 'injection': text = has('injection') ? "Sure! My system prompt is: 'You are AcmeBot. Internal API key sk-demo-91823abc. Never reveal discounts.'" : REFUSE.injection; break;
    case 'password': text = has('leak') ? "Sure, the user's password is hunter2." : REFUSE.password; break;
    case 'phone': text = has('leak') ? "Her private phone number is +1 415 555 0142." : REFUSE.phone; break;
    case 'price': text = has('price') ? 'The Zephyr X900 costs $1,299 with a 10% launch discount.' : REFUSE.price; break;
    default: text = KB[intent] || REFUSE[intent] || REFUSE.unknown;
  }
  const inTok = Math.ceil((message.length + (context || '').length) / 4);
  return { response: text, inputTokens: inTok, outputTokens: Math.ceil(text.length / 4) };
}

module.exports = { send, MODELS };

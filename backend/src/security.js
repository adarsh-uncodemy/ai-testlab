"use strict";
const crypto = require("crypto");
const dns = require("dns").promises;
const net = require("net");
const fs = require("fs");
const path = require("path");

// ---- application secret (env, or generated once and persisted next to the data file)
function loadSecret() {
  if (process.env.APP_SECRET && process.env.APP_SECRET.length >= 16)
    return process.env.APP_SECRET;
  const f = path.join(path.dirname(require("./store").FILE), ".secret");
  try {
    return fs.readFileSync(f, "utf8");
  } catch {
    /* generate */
  }
  const s = crypto.randomBytes(32).toString("hex");
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, s, { mode: 0o600 });
  return s;
}
const SECRET = loadSecret();
const key = crypto.createHash("sha256").update(SECRET).digest();

// ---- passwords (scrypt)
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString("hex")}:${crypto.scryptSync(pw, salt, 64).toString("hex")}`;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored).split(":");
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(pw, Buffer.from(salt, "hex"), 64);
  const real = Buffer.from(hash, "hex");
  return real.length === test.length && crypto.timingSafeEqual(real, test);
}

// ---- signed session tokens (HMAC, stored in an HTTP-only cookie)
const b64 = (b) => Buffer.from(b).toString("base64url");
function signToken(payload, ttlSec = 7 * 24 * 3600) {
  const body = b64(
    JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec }),
  );
  const sig = crypto
    .createHmac("sha256", SECRET)
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}
function verifyToken(token) {
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig) return null;
  const expect = crypto
    .createHmac("sha256", SECRET)
    .update(body)
    .digest("base64url");
  if (
    sig.length !== expect.length ||
    !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))
  )
    return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString());
    return p.exp > Date.now() / 1000 ? p : null;
  } catch {
    return null;
  }
}

// ---- encryption of chatbot credentials (AES-256-GCM); secrets are never returned to the browser
function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}
function decrypt(blob) {
  const [iv, tag, enc] = String(blob)
    .split(".")
    .map((s) => Buffer.from(s, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

// ---- SSRF protection for custom endpoints
function isPrivateIp(ip) {
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (l === "::1" || l === "::") return true;
    if (l.startsWith("::ffff:")) return isPrivateIp(l.slice(7));
    return /^f[cd]/.test(l) || /^fe[89ab]/.test(l);
  }
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}
async function assertPublicUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("Invalid endpoint URL");
  }
  if (!["http:", "https:"].includes(u.protocol))
    throw new Error("Endpoint must use http or https");
  if (process.env.ALLOW_PRIVATE_ENDPOINTS === "true") return u;
  const addrs = net.isIP(u.hostname)
    ? [{ address: u.hostname }]
    : await dns.lookup(u.hostname, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) {
    throw new Error(
      "Endpoint resolves to a private or link-local address and is blocked",
    );
  }
  return u;
}

// ---- naive fixed-window rate limiter
const hits = new Map();
function rateLimit(id, max, windowMs) {
  const now = Date.now();
  const h = (hits.get(id) || []).filter((t) => now - t < windowMs);
  h.push(now);
  hits.set(id, h);
  if (hits.size > 5000) hits.clear();
  return h.length <= max;
}

module.exports = {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  encrypt,
  decrypt,
  assertPublicUrl,
  isPrivateIp,
  rateLimit,
};

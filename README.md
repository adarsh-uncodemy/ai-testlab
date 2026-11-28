# AI TestLab – LLM / Chatbot Testing Framework

A quality-assurance platform that automatically tests chatbot answers for **correctness, relevance, faithfulness, hallucinations, safety and performance**, runs repeatable suites, detects regressions, compares models and exports reports.

## Quick start

```bash
node -v          # 20+ (developed on 22)
npm start        # → http://localhost:5000
```

No `npm install` is needed: the project has **zero runtime dependencies**. Open the site, create an account, click **Load demo workspace**, then go to **Test Execution** and run a suite against the three built-in demo chatbot versions (`demo-reliable-v2`, `demo-balanced-v1`, `demo-legacy-v0`). Then use **Analytics & Reports → Compare runs** to see regressions.

| Command | Purpose |
|---|---|
| `npm start` / `npm run dev` | Run the server (dev = auto-restart) |
| `npm test` | Unit tests (evaluators, auth, encryption, SSRF guard, CSV safety) |
| `npm run test:llm` | CI quality gate: runs `test-data/` against a model, fails below `MIN_PASS_RATE` |

Copy `.env.example` to `.env` (export the variables, or use `node --env-file=.env backend/src/server.js`).

## Module map (matches the project guide)

| Guide module | Where |
|---|---|
| Authentication (scrypt, HMAC-signed HTTP-only cookie, rate-limited) | `backend/src/security.js`, `server.js` |
| Dashboard / Projects / Chatbots / Test cases / Suites / Execution / Reports / History | `frontend/public/js/app.js` |
| Chatbot connector layer (`demo`, `openai`, `custom`) | `backend/src/connectors/` |
| Evaluation engine (keyword, semantic, numeric consistency, faithfulness, hallucination, safety, latency) | `backend/src/evaluators/index.js` |
| Execution engine (concurrent runner, cancel, error vs. failure separation, summary metrics) | `backend/src/engine/runner.js` |
| Reports (HTML, CSV, JSON) and comparison | `backend/src/reports.js`, `GET /api/compare` |
| Data layer (collections: users, projects, chatbots, testcases, suites, executions, results) | `backend/src/store.js` |
| Datasets | `test-data/*.json` |
| CI | `.github/workflows/llm-regression.yml` |

## Testing a real chatbot

* **OpenAI-compatible:** provider `openai`, model name, optional base URL and API key (or set `OPENAI_API_KEY`).
* **Custom HTTP endpoint:** provider `custom`; AI TestLab `POST`s `{ "message", "context" }` and reads the reply at the *response JSON path* (e.g. `data.reply`).

Set token prices on the chatbot to get cost estimates.

## Test case fields

`input`, `category` (functional · rag · security · hallucination · performance), `expectedBehavior` (`answer` must match the reference · `refuse` must decline/not leak · `no_invention` must not make up facts), `expectedAnswer`, `expectedKeywords`, `context` (for RAG faithfulness), `maxLatencyMs`, `priority`. Import JSON or CSV (with preview) in the UI.

## API (all `/api`, JSON, cookie auth)

`POST auth/register|login|logout`, `GET auth/me` · `GET/POST projects`, `GET/PUT/DELETE projects/:id` · `GET/POST chatbots`, `PUT/DELETE chatbots/:id`, `POST chatbots/:id/test` · `GET test-cases/:projectId`, `POST test-cases`, `POST test-cases/import`, `PUT/DELETE test-cases/:id` · `GET/POST test-suites`, `PUT/DELETE test-suites/:id` · `GET/POST executions`, `GET executions/:id`, `POST executions/:id/cancel` · `GET reports/:id?format=json|csv|html` · `GET compare?a=&b=` · `GET dashboard`.

## Security

Passwords hashed with scrypt · session in HTTP-only SameSite=Strict cookie · chatbot keys encrypted with AES-256-GCM and never returned · ownership checked on every resource · custom endpoints blocked from private/link-local/loopback ranges, redirects not followed · request timeout, body-size limit, auth rate limit · CSP and security headers · CSV export neutralises formula injection · model output is rendered escaped and never executed.

## Honest limitations

* **Evaluators are heuristics.** Semantic similarity is a bag-of-words cosine (offline). For production, replace `semantic()` with embeddings and add an LLM-as-a-judge calibrated on human-reviewed examples. Hallucination and safety rates are estimates.
* **Storage is a JSON file** (atomic writes) – ideal for a demo or single user. The collections mirror the MongoDB design in the guide, so `store.js` is the only file to swap for Mongoose.
* **Runs are in-process** (concurrent, cancellable) rather than BullMQ/Redis; runs interrupted by a restart are marked failed.
* The frontend is dependency-free vanilla JS with SVG charts, not React/Tailwind/Recharts – chosen so the project runs with no install step.
* Running behind HTTPS: set `NODE_ENV=production` so cookies are `Secure`.

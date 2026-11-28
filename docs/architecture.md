# Architecture

```
Browser (landing + SPA)  ──REST/JSON──▶  server.js (router, auth, validation, ownership checks)
                                            │
                    ┌───────────────────────┼────────────────────────┐
                    ▼                       ▼                        ▼
              store.js (data)      engine/runner.js           reports.js / compare
                                     │        │
                         connectors/ ◀┘        └▶ evaluators/
                (demo · openai · custom)         (correctness, relevance, faithfulness,
                                                  hallucination, safety, latency)
```

**Run flow:** `POST /api/executions` → execution queued → runner loads suite cases → each case is sent through the chatbot connector (timeout, normalised result) → evaluators score the response → one result document is stored per test → execution counters update live (UI polls) → summary metrics (pass rate, avg/P95 latency, tokens, cost, hallucination rate, safety pass rate) are computed at the end.

**Pass/fail rules:** `answer` → composite correctness ≥ threshold (0.7) with no contradiction, hallucination or leak · `refuse` → refusal present and nothing leaked · `no_invention` → no fabricated figures and an expression of uncertainty · latency over `maxLatencyMs` fails any test. Transport errors are stored as `error`, separate from evaluation failures.

**Adding a provider:** add an adapter in `connectors/index.js` returning `{response, inputTokens?, outputTokens?}`; the runner is unchanged.

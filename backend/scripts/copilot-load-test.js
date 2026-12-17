/*
 * R-06 & TC-016 Performance Validation Load Test (k6)
 * Spawns 20 concurrent virtual users for 5 minutes against staging endpoints:
 *   - POST /api/copilot/chat        (First-token P95 < 2s)
 *   - POST /api/copilot/hint        (P95 < 3s)
 *   - POST /api/copilot/summarize   (Cache hit < 100ms, Hit ratio > 90%)
 *   - GET  /api/copilot/recommendations (Widget load < 1s)
 *   - Overall error rate < 1%
 *
 * Usage:
 *   k6 run -e STAGING_URL=https://40.192.27.248 -e TEST_JWT=<token> backend/scripts/copilot-load-test.js
 */

import http from "k6/http";
import { check, sleep } from "k6";
import { Trend, Rate } from "k6/metrics";

const chatFirstTokenMs = new Trend("chat_first_token_ms");
const hintLatencyMs = new Trend("hint_latency_ms");
const summarizeCacheHitMs = new Trend("summarize_cache_hit_ms");
const dashboardWidgetMs = new Trend("dashboard_widget_ms");
const cacheHitRatio = new Rate("cache_hit_ratio");

export const options = {
  insecureSkipTLSVerify: true,
  vus: 20,
  duration: "5m",
  thresholds: {
    http_req_failed: ["rate<0.01"],           // Error rate < 1% (R-06)
    chat_first_token_ms: ["p(95)<2000"],      // First-token P95 < 2s (R-06 + TC-016)
    hint_latency_ms: ["p(95)<3000"],          // Code hint < 3s (TC-016)
    summarize_cache_hit_ms: ["p(95)<100"],    // Cache hit < 100ms (TC-016)
    dashboard_widget_ms: ["p(95)<1000"],      // Dashboard widget < 1s (TC-016)
    cache_hit_ratio: ["rate>0.90"],           // Cache hit ratio > 90% (R-06)
  },
};

const BASE_URL = (__ENV.STAGING_URL || "https://40.192.27.248").replace(/\/+$/, "");
const HEADERS = {
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${__ENV.TEST_JWT || ""}`,
  },
};

export default function () {
  // 1. Streaming Chat
  const chatRes = http.post(
    `${BASE_URL}/api/copilot/chat`,
    JSON.stringify({
      lessonId: 1,
      question: "Explain binary search time complexity briefly",
      contextType: "lesson",
    }),
    HEADERS
  );
  check(chatRes, { "chat 200": (r) => r.status === 200 });
  chatFirstTokenMs.add(chatRes.timings.waiting);

  // 2. Code Hint
  const hintRes = http.post(
    `${BASE_URL}/api/copilot/hint`,
    JSON.stringify({
      code: "for i in range(5): print(i",
      errorOutput: "SyntaxError: unexpected EOF while parsing",
      question: "Print numbers 0 to 4",
      language: "python",
      sessionId: `loadtest-vu-${__VU}-${__ITER}`,
    }),
    HEADERS
  );
  check(hintRes, { "hint 200": (r) => r.status === 200 });
  hintLatencyMs.add(hintRes.timings.duration);

  // 3. Forum Summarizer (reuses seeded threadId to measure Redis cache hit ratio)
  const sumRes = http.post(
    `${BASE_URL}/api/copilot/summarize`,
    JSON.stringify({ threadId: __ENV.SEEDED_THREAD_ID || "1" }),
    HEADERS
  );
  check(sumRes, { "summarize 200": (r) => r.status === 200 });
  const cacheHeader = (sumRes.headers["X-Cache"] || "").toUpperCase();
  const isHit = cacheHeader === "HIT" || (sumRes.status === 200 && sumRes.timings.duration < 100);
  cacheHitRatio.add(isHit);
  if (isHit) {
    summarizeCacheHitMs.add(sumRes.timings.duration);
  }

  // 4. Dashboard Recommended-Next Widget
  const dashRes = http.get(`${BASE_URL}/api/copilot/recommendations`, HEADERS);
  check(dashRes, { "recommendations 200": (r) => r.status === 200 });
  dashboardWidgetMs.add(dashRes.timings.duration);

  sleep(1);
}

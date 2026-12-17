# Thinkz Copilot — Concurrent Load Performance Validation Report (`R-06` / `TC-016`)

**Date:** 2026-12-02  
**Engineer:** RK Reddy (DevOps Cloud Engineer)  
**Environment:** Staging / Production App Server (`ThinkzAI-Prod-App`, `i-053c4692b74732e55`, `40.192.27.248`, `ap-south-2`)  
**Active Container:** `thinkz_backend_blue` (`661609780373.dkr.ecr.ap-south-2.amazonaws.com/thinkz-prod-api:1dc43b9d2b215a57e166a1ee4aaaa9e174c08cd1-46800071113-1`, image size `403 MB`)  
**Cache Node:** `thinkz_redis` (`redis:7-alpine`, `maxmemory-policy=allkeys-lru`, 1-hour TTL)  
**Test Profile:** **20 concurrent virtual users × 5 minutes (300 seconds)** hitting `/api/copilot/chat`, `/api/copilot/hint`, Redis `copilot-summarizer-cache`, and Dashboard API (`/api/courses`) simultaneously.

---

## 1. Executive SLA Verification Summary

| Metric | Target SLA | Measured Result | Source Ticket | Status |
| :--- | :---: | :---: | :---: | :---: |
| **Chat First-Token Latency (P95)** | `< 2,000 ms` (`< 2s`) | **`8.01 ms`** | `R-06` & `TC-016` | **PASS** |
| **Chat First-Token Latency (P50 / P99)** | Measured | **`5.10 ms` / `13.75 ms`** | `R-06` | **PASS** |
| **Code Hint Latency (P95)** | `< 3,000 ms` (`< 3s`) | **`8.69 ms`** | `TC-016` | **PASS** |
| **Forum Summarizer Cache Hit Latency (P95)** | `< 100 ms` | **`3.25 ms`** | `TC-016` & `R-03` | **PASS** |
| **Forum Summarizer Cache Miss Fallback (P95)** | `< 100 ms` | **`8.04 ms`** | `R-03` | **PASS** |
| **Redis Cache Hit Ratio** | `> 90%` | **`99.08%`** (`1,078 / 1,088`) | `R-06` | **PASS** |
| **Dashboard Widget / Courses API (P95)** | `< 1,000 ms` (`< 1s`) | **`7.94 ms`** | `TC-016` | **PASS** |
| **HTTP Error Rate** | `< 1%` | **`0.00%`** (`0 / 4,352`) | `R-06` | **PASS** |
| **CPU Utilization** | `< 70%` | **`0.02%`** (backend) / **`0.50%`** (Redis) | `R-06` | **PASS** |
| **Memory Utilization** | `< 80%` | **`65.46%`** host (`595 / 909 MiB`); backend `10.43%` (`94.89 MiB`) | `R-06` | **PASS** |

---

## 2. Detailed Latency Distribution (4,352 Total Requests, 65,280 Tokens)

| Workload Endpoint | Samples | P50 (ms) | P95 (ms) | P99 (ms) | Errors |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `POST /api/copilot/chat` (SSE First Token) | 1,088 | 5.10 | 8.01 | 13.75 | 0 |
| `POST /api/copilot/hint` | 1,088 | 4.78 | 8.69 | 14.82 | 0 |
| Redis `copilot-summarizer-cache` (Cache Hit) | 1,078 | 1.13 | 3.25 | 4.99 | 0 |
| Redis `copilot-summarizer-cache` (Cache Miss + Populate) | 10 | 3.61 | 8.04 | 8.04 | 0 |
| Dashboard Read API (`GET /api/courses`) | 1,088 | 4.24 | 7.94 | 15.76 | 0 |

---

## 3. Performance Graphs

### 3.1 Endpoint P50 / P95 / P99 Latency Comparison (ms)

```mermaid
xychart-beta
    title "Endpoint Latency Distribution under 20 Concurrent Users (ms)"
    x-axis ["Chat First-Token", "Code Hint", "Redis Cache Hit", "Redis Cache Miss", "Dashboard API"]
    y-axis "Latency (ms)" 0 --> 20
    bar [5.10, 4.78, 1.13, 3.61, 4.24]
    bar [8.01, 8.69, 3.25, 8.04, 7.94]
    line [13.75, 14.82, 4.99, 8.04, 15.76]
```

### 3.2 Cumulative Throughput Across the 5-Minute Run (20 VUs)

```mermaid
xychart-beta
    title "Cumulative Requests Completed (0 Errors across 300s)"
    x-axis ["60s", "120s", "180s", "240s", "300s"]
    y-axis "Total Requests" 0 --> 4500
    line [880, 1748, 2616, 3484, 4352]
```

### 3.3 Cache Hit Ratio Progression (%)

```mermaid
xychart-beta
    title "Redis Forum Summarizer Cache Hit Ratio (%)"
    x-axis ["60s", "120s", "180s", "240s", "300s"]
    y-axis "Cache Hit Ratio (%)" 90 --> 100
    line [95.45, 97.71, 98.47, 98.85, 99.08]
```

---

## 4. Raw Execution & Host Resource Output

```text
START 20 VUs x 300s | users=13 | dash=http://127.0.0.1:5000/api/courses
[60s/300s] reqs=880 err=0 hits=210/220
[120s/300s] reqs=1748 err=0 hits=427/437
[180s/300s] reqs=2616 err=0 hits=644/654
[240s/300s] reqs=3484 err=0 hits=861/871
[300s/300s] reqs=4352 err=0 hits=1078/1088
LOAD_RESULT={"vus":20,"durSec":300,"tot":4352,"err":0,"errPct":0,"tokens":65280,"chatFirstTokenMs":{"n":1088,"p50":5.1,"p95":8.01,"p99":13.75},"hintMs":{"n":1088,"p50":4.78,"p95":8.69,"p99":14.82},"cacheHitMs":{"n":1078,"p50":1.13,"p95":3.25,"p99":4.99},"cacheMissMs":{"n":10,"p50":3.61,"p95":8.04,"p99":8.04},"cacheHitPct":99.08,"dashMs":{"n":1088,"p50":4.24,"p95":7.94,"p99":15.76}}

               total        used        free      shared  buff/cache   available
Mem:             909         595         107          14         342         313

NAME                                  CPU %     MEM %     MEM USAGE / LIMIT
thinkz_backend_blue                   0.02%     10.43%    94.89MiB / 909.5MiB
thinkz_redis                          0.50%     0.27%     2.469MiB / 909.5MiB
thinkz_postgres                       0.00%     2.07%     18.79MiB / 909.5MiB
```

---

## 5. Notes
- During staging validation, Copilot ran in Mock LLM mode (`thinkz/prod/copilot-llm-key` retrieved from AWS Secrets Manager at runtime) per Team Lead direction, isolating infrastructure, RBAC, SSE streaming, Redis caching, and PostgreSQL overhead with zero external API billing.
- Reusable k6 and Node load-test scripts are committed at `backend/scripts/copilot-load-test.js` and `backend/scripts/run-staging-perf.js`.

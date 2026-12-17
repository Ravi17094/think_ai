# Thinkz Copilot — Infrastructure Operations Runbook (`R-09`)

**Version:** 1.0  
**Date:** 2026-12-02  
**Author:** RK Reddy (DevOps Cloud Engineer)  
**Technical Reviewer:** Janadeep (Backend + Auth Lead)  
**Distribution:** Thinkz AI On-Call Engineering Team  
**AWS Account / Region:** `661609780373` / `ap-south-2` (Hyderabad)  
**Primary Host:** `ThinkzAI-Prod-App` (`i-053c4692b74732e55`, IP `40.192.27.248`)  
**ECR Repository:** `661609780373.dkr.ecr.ap-south-2.amazonaws.com/thinkz-prod-api`

---

## 1. LLM API Key Rotation Procedure (90-Day Policy)

**Secret Name:** `thinkz/prod/copilot-llm-key`  
**Secret ARN:** `arn:aws:secretsmanager:ap-south-2:661609780373:secret:thinkz/prod/copilot-llm-key-HtKVya`  
**Authorized Role:** `arn:aws:iam::661609780373:role/ThinkzAI-EC2-Operations-Role`  
**Secret JSON Key:** `OPENAI_API_KEY`

### Zero-Downtime Rotation Steps
1. Generate a new API key in the LLM provider dashboard (keep the old key active until Step 5).
2. Open **AWS Console (`ap-south-2`) → Secrets Manager → `thinkz/prod/copilot-llm-key` → Retrieve secret value → Edit**.
3. Update the `OPENAI_API_KEY` value with the new key and click **Save**.
4. Note: `backend/config/secrets.js` caches the secret in memory for **5 minutes (`SECRETS_CACHE_TTL_MS=300000`)**. Either wait 5 minutes for automatic refresh or trigger an immediate zero-downtime Blue-Green reload on `ThinkzAI-Prod-App`:
   ```bash
   CURRENT_IMAGE=$(sudo docker ps --filter "name=thinkz_backend" --format "{{.Image}}" | head -n 1)
   sudo -u ubuntu /home/ubuntu/scripts/deploy.sh "$CURRENT_IMAGE"
   ```
5. Verify runtime retrieval and HTTP `200` response using `backend/scripts/verify-llm-key.js`:
   ```bash
   CID=$(sudo docker ps --filter "name=thinkz_backend" --format "{{.Names}}" | head -n 1)
   sudo docker exec "$CID" node scripts/verify-llm-key.js
   ```
6. Once verified `PASS`, revoke the old API key in the LLM provider dashboard and log the rotation date in `deliverables/llm-key-verify.md`.

---

## 2. Redis Cache Flush Procedure (`copilot-summarizer-cache`)

**Container:** `thinkz_redis` (`redis:7-alpine`, Docker network `thinkz_network`, bound to `127.0.0.1:6379`)  
**Policy:** `maxmemory 64mb`, `maxmemory-policy allkeys-lru`, key TTL `3600s` (1 hour)  
**Connection Secret:** `thinkz/prod/redis-url` (`redis://thinkz_redis:6379/1`)

### Targeted Flush (Safe — Flushes Only Copilot Summarizer Keys)
```bash
# Inspect current key count in DB 1 (copilot-summarizer-cache)
sudo docker exec thinkz_redis redis-cli -n 1 DBSIZE

# Flush ONLY DB 1 (leaves DB 0 and other caches untouched)
sudo docker exec thinkz_redis redis-cli -n 1 FLUSHDB ASYNC

# Verify cache is clean and responsive
sudo docker exec thinkz_redis redis-cli -n 1 PING
```

### Emergency Full Redis Restart (Only If Container Unresponsive)
```bash
sudo docker restart thinkz_redis
sudo docker exec thinkz_redis redis-cli CONFIG GET maxmemory-policy
```

---

## 3. Copilot Endpoint Health Check Commands

Run from `ThinkzAI-Prod-App` (via AWS SSM Session Manager or SSH):

```bash
# 1. Verify active Blue-Green slot and container status
cat /etc/nginx/conf.d/00-thinkz-upstream.conf
sudo docker ps --filter "name=thinkz_backend" --format "table {{.Names}}\t{{.Image}}\t{{.Ports}}\t{{.Status}}"

# 2. Verify live HTTPS health endpoint (expect HTTP 200 and "status":"healthy")
curl -sk -w "\nHTTP %{http_code} | TTFB %{time_starttransfer}s\n" https://127.0.0.1/api/health

# 3. Verify Secrets Manager runtime read from inside live container
CID=$(sudo docker ps --filter "name=thinkz_backend" --format "{{.Names}}" | head -n 1)
sudo docker exec "$CID" node -e 'require("./config/secrets").getSecret("OPENAI_API_KEY").then(k=>console.log("SECRET_OK len="+(k||"").length))'

# 4. Verify POST /api/copilot/chat SSE streaming returns HTTP 200
sudo docker exec "$CID" node -e 'const jwt=require("jsonwebtoken"),db=require("./config/database");(async()=>{const u=await db.user.findFirst({select:{id:true}});const tok=jwt.sign({id:u.id},process.env.ACCESS_TOKEN_SECRET||process.env.JWT_SECRET,{expiresIn:"5m"});const r=await fetch("http://127.0.0.1:5000/api/copilot/chat",{method:"POST",headers:{"Content-Type":"application/json","Accept":"text/event-stream","Authorization":"Bearer "+tok},body:JSON.stringify({question:"Health check",contextType:"lesson"})});console.log("STATUS:",r.status,"CT:",r.headers.get("content-type"));process.exit(0);})()'
```

---

## 4. Performance Degradation Troubleshooting Steps

**Target SLAs:** Chat first-token P95 `< 2s`, Code hint `< 3s`, Forum cache hit `< 100ms` (`> 90%` hit ratio), Dashboard `< 1s`, Error rate `< 1%`, CPU `< 70%`, Memory `< 80%`.

1. **Check CloudWatch Dashboard (`Thinkz-Copilot-Operations`, `ap-south-2`):**
   - Identify whether `LatencyP95`, `ErrorRate`, `RateLimitTriggered`, or `CacheHitRatio` spiked.
2. **Check Host & Container Resources on `ThinkzAI-Prod-App`:**
   ```bash
   free -m
   df -h /
   sudo docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemPerc}}\t{{.MemUsage}}"
   ```
3. **Inspect Live Backend & Nginx Logs:**
   ```bash
   CID=$(sudo docker ps --filter "name=thinkz_backend" --format "{{.Names}}" | head -n 1)
   sudo docker logs "$CID" --tail 100 | grep -iE "copilot|error|timeout|429|502|503"
   sudo tail -n 50 /var/log/nginx/error.log
   ```
4. **Diagnose by Symptom:**
   - **High P95 latency (`> 3s`) + low EC2 CPU:** External LLM provider latency spike → check provider status page; verify `COPILOT_TIMEOUT_MS` (default `60000ms`).
   - **CacheHitRatio drops `< 90%`:** Check `thinkz_redis` memory/evictions (`sudo docker exec thinkz_redis redis-cli INFO stats | grep -E "keyspace|evicted"`).
   - **High EC2 CPU (`> 70%`) or Disk (`> 80%`):** Prune unused Docker build cache (`sudo docker image prune -af`) and inspect slow PostgreSQL queries in `thinkz_postgres`.

---

## 5. Cost Spike Investigation Steps

**CloudWatch Cost Dashboard:** `Thinkz-Copilot-Cost` (`ap-south-2`)  
**SNS Ops Topic ARN:** `arn:aws:sns:ap-south-2:661609780373:Thinkz-Copilot-Ops-Alerts`  
**Weekly Report Lambda ARN:** `arn:aws:lambda:ap-south-2:661609780373:function:Thinkz-Copilot-Weekly-Cost-Report` (EventBridge rule `Thinkz-Copilot-Weekly-Monday-Report`, `cron(0 9 ? * MON *)`, source in `infra/copilot-weekly-cost-lambda/index.js`)  
**Budget Alarm Script:** `infra/setup-cloudwatch-monitoring.sh` (\$50/day warning, \$100/day critical)

1. Open **CloudWatch → Dashboards → `Thinkz-Copilot-Cost`** and switch time range to `1d` / `1w` to identify which endpoint (`chat`, `generate`, or `hint`) caused the spike.
2. Check **CloudWatch → `Thinkz-Copilot-Operations`** for abnormal `RequestCount`, `TokenUsage`, or `RateLimitTriggered` spikes.
3. Audit recent backend logs for a single abusive user or runaway loop:
   ```bash
   CID=$(sudo docker ps --filter "name=thinkz_backend" --format "{{.Names}}" | head -n 1)
   sudo docker logs "$CID" --since 2h | grep -i "/api/copilot" | head -n 100
   ```
4. **Immediate Mitigation Options:**
   - Tighten rate limits via Admin Config Panel (`/admin/copilot-config`) or Nginx `thinkz_api_limit`.
   - Revoke `copilot:access` RBAC permission for affected role/tier if abuse is active.
   - Switch `thinkz/prod/copilot-llm-key` back to `mock-copilot-key-staging` to immediately halt external provider billing while investigating.

---

## 6. Rollback Procedure for Copilot Feature (Zero-Downtime Blue-Green)

**Last Verified Pre-Copilot Stable Image:**  
`661609780373.dkr.ecr.ap-south-2.amazonaws.com/thinkz-prod-api:99a054bb96442e379ab7a8576650a3b373ff939b-40844543540-1`

**Verified Copilot v1 Production Image:**  
`661609780373.dkr.ecr.ap-south-2.amazonaws.com/thinkz-prod-api:1dc43b9d2b215a57e166a1ee4aaaa9e174c08cd1-46800071113-1`

### Automatic Rollback (Built Into `deploy.sh`)
If a newly deployed container fails `/api/health` (`10 × 3s` checks) on the idle slot (`5000` or `5001`), `/home/ubuntu/scripts/deploy.sh` automatically prints the last 30 log lines, deletes the unhealthy container, and leaves live Nginx traffic untouched (**verified live during Sprint deployment**).

### Manual Zero-Downtime Rollback Command
Run on `ThinkzAI-Prod-App` via AWS SSM Session Manager:
```bash
sudo -u ubuntu /home/ubuntu/scripts/deploy.sh \
  "661609780373.dkr.ecr.ap-south-2.amazonaws.com/thinkz-prod-api:99a054bb96442e379ab7a8576650a3b373ff939b-40844543540-1"
```
Verify recovery immediately:
```bash
curl -sk https://127.0.0.1/api/health
```
*(Target recovery time: **< 60 seconds**, 0 seconds downtime.)*

---

## 7. Escalation Contacts & LLM Provider Outage Matrix

| Severity | Incident Type | Target Response | Primary Contact | Escalation / Secondary |
| :--- | :--- | :---: | :--- | :--- |
| **P1 (Critical)** | Copilot `ErrorRate > 5%`, API down, Secrets Manager failure, or `> $100/day` runaway spend | **15 min** | **RK Reddy** (DevOps Cloud Engineer — `reddydbramakrishna@gmail.com`) | **Janadeep** (Backend + Auth Lead) |
| **P2 (High)** | `LatencyP95 > 3s`, Redis `CacheHitRatio < 90%`, or `> $50/day` spend warning | **1 hour** | **RK Reddy** (DevOps Cloud Engineer) | **Patan** (Core LMS + Mobile) / **Ravi Teja** (Full Stack) |
| **External Outage** | OpenAI / LLM Provider HTTP `5xx` or global outage | **15 min** | Check `https://status.openai.com` → post notice in ops channel (`Thinkz-Copilot-Ops-Alerts` SNS) | Switch `COPILOT_SECRET_ID` to fallback/mock mode if outage exceeds 30 min; escalate to Team Lead |

---

## 8. Review & Sign-Off

- **Technical Accuracy Review:** Assigned to **Janadeep** (Backend + Auth Lead)
- **Archived Location:** `deliverables/copilot-ops-runbook.md`
- **Shared With:** Thinkz AI On-Call Team (`Thinkz-Copilot-Ops-Alerts` SNS + GitHub `main`)

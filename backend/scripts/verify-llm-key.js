#!/usr/bin/env node
/*
 * R-01 / TC-002 Verification Script:
 * Reads thinkz/prod/copilot-llm-key from AWS Secrets Manager at runtime
 * via backend/config/secrets.js (no hardcoded credentials) and verifies
 * connectivity to the configured LLM endpoint (or local mock mode).
 *
 * Usage:
 *   AWS_REGION=ap-south-2 COPILOT_SECRET_ID=thinkz/prod/copilot-llm-key node scripts/verify-llm-key.js
 */

const { getSecret } = require("../config/secrets");

function maskSecret(val) {
  if (!val || val.length < 8) return "***";
  return `${val.slice(0, 4)}***${val.slice(-4)} (len=${val.length})`;
}

async function main() {
  const region = process.env.AWS_REGION || "ap-south-2";
  const secretId = process.env.COPILOT_SECRET_ID || "thinkz/prod/copilot-llm-key";
  const baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");

  process.env.AWS_REGION = region;
  process.env.COPILOT_SECRET_ID = secretId;

  console.log("=== Thinkz Copilot LLM Secret Runtime Verification ===");
  console.log(`Timestamp : ${new Date().toISOString()}`);
  console.log(`AWS Region: ${region}`);
  console.log(`Secret ID : ${secretId}`);

  const startedAt = Date.now();
  const apiKey = await getSecret("OPENAI_API_KEY");
  const fetchMs = Date.now() - startedAt;

  if (!apiKey) {
    throw new Error("OPENAI_API_KEY was empty or missing in Secrets Manager.");
  }

  console.log(`Secret Read: SUCCESS (${fetchMs} ms)`);
  console.log(`Masked Key : ${maskSecret(apiKey)}`);

  // If mock placeholder key is configured (per TL mock LLM mode), verify against
  // a configured health/mock URL or report mock verification cleanly.
  if (apiKey.startsWith("mock-")) {
    const verifyUrl = process.env.COPILOT_HEALTH_URL || "https://40.192.27.248/api/health";
    console.log(`LLM Mode   : mock (placeholder key detected)`);
    console.log(`Health URL : ${verifyUrl}`);
    const res = await fetch(verifyUrl);
    console.log(`HTTP Status: ${res.status}`);
    if (res.status !== 200) {
      throw new Error(`Expected HTTP 200 from ${verifyUrl}, received ${res.status}`);
    }
    console.log("RESULT     : PASS (Secrets Manager runtime read + HTTP 200 verified)");
    return;
  }

  // Real LLM provider verification
  const providerRes = await fetch(`${baseUrl}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  console.log(`Provider   : ${baseUrl}/models`);
  console.log(`HTTP Status: ${providerRes.status}`);
  if (providerRes.status !== 200) {
    throw new Error(`Expected HTTP 200 from LLM provider, received ${providerRes.status}`);
  }
  console.log("RESULT     : PASS (Secrets Manager runtime read + LLM provider HTTP 200 verified)");
}

main().catch((err) => {
  console.error("RESULT     : FAIL");
  console.error("Error      :", err.message);
  process.exit(1);
});

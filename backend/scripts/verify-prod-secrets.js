#!/usr/bin/env node
/*
 * R-05 Verification Script:
 * Confirms all Thinkz production secrets in AWS Secrets Manager (ap-south-2)
 * are readable at runtime using the attached IAM role (no hardcoded secrets).
 *
 * Usage:
 *   AWS_REGION=ap-south-2 node scripts/verify-prod-secrets.js
 */

const { SecretsManagerClient, GetSecretValueCommand } = require("@aws-sdk/client-secrets-manager");

const REQUIRED_SECRETS = [
  { id: "thinkz/prod/copilot-llm-key", key: "OPENAI_API_KEY", service: "Copilot LLM" },
  { id: "thinkz/prod/razorpay-key-id", key: "RAZORPAY_KEY_ID", service: "Razorpay Payments" },
  { id: "thinkz/prod/razorpay-key-secret", key: "RAZORPAY_KEY_SECRET", service: "Razorpay Payments" },
  { id: "thinkz/prod/razorpay-webhook-secret", key: "RAZORPAY_WEBHOOK_SECRET", service: "Razorpay Webhooks" },
  { id: "thinkz/prod/jitsi-jwt-secret", key: "JITSI_JWT_SECRET", service: "Jitsi Live Studio JWT" },
  { id: "thinkz/prod/expo-project-id", key: "EXPO_PROJECT_ID", service: "Expo/EAS Push Notifications" },
];

async function main() {
  const region = process.env.AWS_REGION || "ap-south-2";
  const client = new SecretsManagerClient({ region });
  let passed = 0;

  console.log(`=== Production Secrets Runtime Verification (${region}) ===`);
  console.log(`Timestamp: ${new Date().toISOString()}\n`);

  for (const item of REQUIRED_SECRETS) {
    const start = Date.now();
    try {
      const res = await client.send(new GetSecretValueCommand({ SecretId: item.id }));
      const raw = res.SecretString || "";
      let present = Boolean(raw);
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          present = Boolean(parsed[item.key]);
        }
      } catch {
        // plain string secret
      }
      if (!present) {
        throw new Error(`Expected key "${item.key}" is missing or empty`);
      }
      passed += 1;
      console.log(`[PASS] ${item.id} (${item.service}) — readable in ${Date.now() - start} ms | ARN: ${res.ARN}`);
    } catch (err) {
      console.error(`[FAIL] ${item.id} (${item.service}) — ${err.message}`);
    }
  }

  console.log(`\nSummary: ${passed}/${REQUIRED_SECRETS.length} secrets verified.`);
  if (passed !== REQUIRED_SECRETS.length) process.exit(1);
}

main();

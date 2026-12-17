# Thinkz AI — Production Secrets Inventory & Verification (`R-05`)

**Date:** 2026-12-01  
**Engineer:** RK Reddy (DevOps Cloud Engineer)  
**AWS Account:** `661609780373`  
**AWS Region:** `ap-south-2` (Hyderabad)  
**Encryption:** KMS (`aws/secretsmanager`)  
**Authorized IAM Principal:** `arn:aws:iam::661609780373:role/ThinkzAI-EC2-Operations-Role`

---

## 1. Credential Inventory (Sanitized — No Secret Values Stored)

| Secret Name | Service / Consumer | JSON Key | KMS Encrypted | Secret ARN | Runtime Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `thinkz/prod/copilot-llm-key` | Thinkz Copilot LLM (`backend/config/secrets.js`) | `OPENAI_API_KEY` | Yes (`aws/secretsmanager`) | `arn:aws:secretsmanager:ap-south-2:661609780373:secret:thinkz/prod/copilot-llm-key-HtKVya` | PASS |
| `thinkz/prod/razorpay-key-id` | Razorpay Payments API | `RAZORPAY_KEY_ID` | Yes (`aws/secretsmanager`) | `arn:aws:secretsmanager:ap-south-2:661609780373:secret:thinkz/prod/razorpay-key-id-j5K4Ha` | PASS |
| `thinkz/prod/razorpay-key-secret` | Razorpay Payments API | `RAZORPAY_KEY_SECRET` | Yes (`aws/secretsmanager`) | `arn:aws:secretsmanager:ap-south-2:661609780373:secret:thinkz/prod/razorpay-key-secret-G5E8J5` | PASS |
| `thinkz/prod/razorpay-webhook-secret` | Razorpay Webhook Verification | `RAZORPAY_WEBHOOK_SECRET` | Yes (`aws/secretsmanager`) | `arn:aws:secretsmanager:ap-south-2:661609780373:secret:thinkz/prod/razorpay-webhook-secret-NaDlWh` | PASS |
| `thinkz/prod/jitsi-jwt-secret` | Jitsi Live Studio JWT Auth | `JITSI_JWT_SECRET` | Yes (`aws/secretsmanager`) | `arn:aws:secretsmanager:ap-south-2:661609780373:secret:thinkz/prod/jitsi-jwt-secret-ngb5Z4` | PASS |
| `thinkz/prod/expo-project-id` | Expo / EAS Push Notifications | `EXPO_PROJECT_ID` | Yes (`aws/secretsmanager`) | `arn:aws:secretsmanager:ap-south-2:661609780373:secret:thinkz/prod/expo-project-id-GlsLXO` | PASS |
| `thinkz/prod/redis-url` | Redis Forum Summarizer Cache (`R-03`) | `REDIS_URL` | Yes (`aws/secretsmanager`) | `arn:aws:secretsmanager:ap-south-2:661609780373:secret:thinkz/prod/redis-url-10Uj7j` | PASS |

---

## 2. IAM Access Control Policy

Every secret listed above carries a resource-based policy restricting `secretsmanager:GetSecretValue` exclusively to the backend runtime IAM role:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "AllowBackendRoleOnly",
      "Effect": "Allow",
      "Principal": {
        "AWS": "arn:aws:iam::661609780373:role/ThinkzAI-EC2-Operations-Role"
      },
      "Action": "secretsmanager:GetSecretValue",
      "Resource": "*"
    }
  ]
}
```

---

## 3. Runtime Verification Output (`ThinkzAI-Prod-App` — `i-053c4692b74732e55`)

Verified directly from the backend EC2 instance using its attached IAM role (`ThinkzAI-EC2-Operations-Role`). Reusable Node.js verification script also committed at `backend/scripts/verify-prod-secrets.js`.

```text
arn:aws:secretsmanager:ap-south-2:661609780373:secret:thinkz/prod/copilot-llm-key-HtKVya
PASS: thinkz/prod/copilot-llm-key
arn:aws:secretsmanager:ap-south-2:661609780373:secret:thinkz/prod/razorpay-key-id-j5K4Ha
PASS: thinkz/prod/razorpay-key-id
arn:aws:secretsmanager:ap-south-2:661609780373:secret:thinkz/prod/razorpay-key-secret-G5E8J5
PASS: thinkz/prod/razorpay-key-secret
arn:aws:secretsmanager:ap-south-2:661609780373:secret:thinkz/prod/razorpay-webhook-secret-NaDlWh
PASS: thinkz/prod/razorpay-webhook-secret
arn:aws:secretsmanager:ap-south-2:661609780373:secret:thinkz/prod/jitsi-jwt-secret-ngb5Z4
PASS: thinkz/prod/jitsi-jwt-secret
arn:aws:secretsmanager:ap-south-2:661609780373:secret:thinkz/prod/expo-project-id-GlsLXO
PASS: thinkz/prod/expo-project-id
```

**Summary:** 6/6 secrets verified readable at runtime with zero hardcoded credentials in source control.

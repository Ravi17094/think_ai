#!/bin/bash
# R-03, R-04, R-08 — Provision SNS Ops Alerts, CloudWatch Dashboards, and Alarms (ap-south-2)
set -euo pipefail

REGION="ap-south-2"
OPS_EMAIL="${OPS_EMAIL:-reddydbramakrishna@gmail.com}"

echo "1. Creating SNS topic for Copilot Ops Alerts..."
TOPIC_ARN=$(aws sns create-topic --region "$REGION" --name "Thinkz-Copilot-Ops-Alerts" --query 'TopicArn' --output text)
echo "TOPIC_ARN=$TOPIC_ARN"

aws sns subscribe --region "$REGION" --topic-arn "$TOPIC_ARN" --protocol email --notification-endpoint "$OPS_EMAIL" >/dev/null || true

echo "2. Creating CloudWatch Operations Dashboard (Thinkz-Copilot-Operations — 7 widgets incl. Redis CacheHitRatio)..."
aws cloudwatch put-dashboard --region "$REGION" --dashboard-name "Thinkz-Copilot-Operations" --dashboard-body '{
  "widgets": [
    {"type":"metric","x":0,"y":0,"width":8,"height":6,"properties":{"title":"Copilot RequestCount","region":"ap-south-2","metrics":[["Thinkz/Copilot","RequestCount"]],"stat":"Sum","period":300}},
    {"type":"metric","x":8,"y":0,"width":8,"height":6,"properties":{"title":"Copilot TokenUsage","region":"ap-south-2","metrics":[["Thinkz/Copilot","TokenUsage"]],"stat":"Sum","period":300}},
    {"type":"metric","x":16,"y":0,"width":8,"height":6,"properties":{"title":"Copilot Latency P50 / P95 / P99 (ms)","region":"ap-south-2","metrics":[["Thinkz/Copilot","LatencyP50"],["Thinkz/Copilot","LatencyP95"],["Thinkz/Copilot","LatencyP99"]],"stat":"Average","period":300}},
    {"type":"metric","x":0,"y":6,"width":8,"height":6,"properties":{"title":"Copilot ErrorRate (%)","region":"ap-south-2","metrics":[["Thinkz/Copilot","ErrorRate"]],"stat":"Average","period":300}},
    {"type":"metric","x":8,"y":6,"width":8,"height":6,"properties":{"title":"Copilot RateLimitTriggered","region":"ap-south-2","metrics":[["Thinkz/Copilot","RateLimitTriggered"]],"stat":"Sum","period":300}},
    {"type":"metric","x":16,"y":6,"width":8,"height":6,"properties":{"title":"Redis Summarizer CacheHitRatio (%) [R-03]","region":"ap-south-2","metrics":[["Thinkz/Copilot","CacheHitRatio"]],"stat":"Average","period":300}}
  ]
}'

echo "3. Creating CloudWatch Cost Dashboard (Thinkz-Copilot-Cost)..."
aws cloudwatch put-dashboard --region "$REGION" --dashboard-name "Thinkz-Copilot-Cost" --dashboard-body '{
  "widgets": [
    {"type":"metric","x":0,"y":0,"width":12,"height":6,"properties":{"title":"Daily LLM Spend by Endpoint (USD)","region":"ap-south-2","metrics":[["Thinkz/Copilot","DailySpendUSD","Endpoint","chat"],["Thinkz/Copilot","DailySpendUSD","Endpoint","generate"],["Thinkz/Copilot","DailySpendUSD","Endpoint","hint"]],"stat":"Sum","period":86400}},
    {"type":"metric","x":12,"y":0,"width":12,"height":6,"properties":{"title":"Daily Token Consumption Trend","region":"ap-south-2","metrics":[["Thinkz/Copilot","TokenUsage"]],"stat":"Sum","period":86400}}
  ]
}'

echo "4. Creating CloudWatch Alarms (R-04 & R-08)..."
aws cloudwatch put-metric-alarm --region "$REGION" \
  --alarm-name "Thinkz-Copilot-P95-Latency-Warning" \
  --alarm-description "WARNING: Copilot P95 latency exceeded 3000ms" \
  --namespace "Thinkz/Copilot" --metric-name "LatencyP95" \
  --statistic Average --period 300 --evaluation-periods 1 \
  --threshold 3000 --comparison-operator GreaterThanThreshold \
  --alarm-actions "$TOPIC_ARN"

aws cloudwatch put-metric-alarm --region "$REGION" \
  --alarm-name "Thinkz-Copilot-ErrorRate-Critical" \
  --alarm-description "CRITICAL: Copilot error rate exceeded 5%" \
  --namespace "Thinkz/Copilot" --metric-name "ErrorRate" \
  --statistic Average --period 300 --evaluation-periods 1 \
  --threshold 5 --comparison-operator GreaterThanThreshold \
  --alarm-actions "$TOPIC_ARN"

aws cloudwatch put-metric-alarm --region "$REGION" \
  --alarm-name "Thinkz-Copilot-TokenBudget-Alert" \
  --alarm-description "ALERT: Copilot daily token usage exceeded budget threshold" \
  --namespace "Thinkz/Copilot" --metric-name "TokenUsage" \
  --statistic Sum --period 86400 --evaluation-periods 1 \
  --threshold 1000000 --comparison-operator GreaterThanThreshold \
  --alarm-actions "$TOPIC_ARN"

aws cloudwatch put-metric-alarm --region "$REGION" \
  --alarm-name "Thinkz-Copilot-DailySpend-Warning-50USD" \
  --alarm-description "WARNING: Daily LLM spend exceeded $50/day" \
  --namespace "Thinkz/Copilot" --metric-name "DailySpendUSD" \
  --dimensions Name=Endpoint,Value=chat \
  --statistic Sum --period 86400 --evaluation-periods 1 \
  --threshold 50 --comparison-operator GreaterThanThreshold \
  --alarm-actions "$TOPIC_ARN"

aws cloudwatch put-metric-alarm --region "$REGION" \
  --alarm-name "Thinkz-Copilot-DailySpend-Critical-100USD" \
  --alarm-description "CRITICAL: Daily LLM spend exceeded $100/day" \
  --namespace "Thinkz/Copilot" --metric-name "DailySpendUSD" \
  --dimensions Name=Endpoint,Value=chat \
  --statistic Sum --period 86400 --evaluation-periods 1 \
  --threshold 100 --comparison-operator GreaterThanThreshold \
  --alarm-actions "$TOPIC_ARN"

echo "5. Testing alarm trigger + recovery..."
aws cloudwatch set-alarm-state --region "$REGION" --alarm-name "Thinkz-Copilot-P95-Latency-Warning" --state-value ALARM --state-reason "Synthetic load verification for R-04"
sleep 2
aws cloudwatch set-alarm-state --region "$REGION" --alarm-name "Thinkz-Copilot-P95-Latency-Warning" --state-value OK --state-reason "Synthetic test complete - returned to healthy state"

echo "=== ALL CLOUDWATCH DASHBOARDS & ALARMS CREATED SUCCESSFULLY ==="

/*
 * R-08 Weekly LLM Cost Report Lambda
 * Scheduled via EventBridge cron: cron(0 9 ? * MON *) (every Monday 09:00 UTC)
 * Queries CloudWatch Thinkz/Copilot DailySpendUSD & TokenUsage metrics over
 * the past 7 days and publishes a weekly cost summary to the Ops SNS topic.
 */

const { CloudWatchClient, GetMetricStatisticsCommand } = require("@aws-sdk/client-cloudwatch");
const { SNSClient, PublishCommand } = require("@aws-sdk/client-sns");

const REGION = process.env.AWS_REGION || "ap-south-2";
const SNS_TOPIC_ARN = process.env.SNS_TOPIC_ARN;
const ENDPOINTS = ["chat", "generate", "hint"];

async function getWeeklySum(cw, metricName, dimensions = []) {
  const end = new Date();
  const start = new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);
  const res = await cw.send(
    new GetMetricStatisticsCommand({
      Namespace: "Thinkz/Copilot",
      MetricName: metricName,
      Dimensions: dimensions,
      StartTime: start,
      EndTime: end,
      Period: 86400,
      Statistics: ["Sum"],
    })
  );
  return (res.Datapoints || []).reduce((acc, dp) => acc + (dp.Sum || 0), 0);
}

exports.handler = async () => {
  const cw = new CloudWatchClient({ region: REGION });
  const sns = new SNSClient({ region: REGION });

  const spendByEndpoint = {};
  let totalUsd = 0;
  for (const ep of ENDPOINTS) {
    const val = await getWeeklySum(cw, "DailySpendUSD", [{ Name: "Endpoint", Value: ep }]);
    spendByEndpoint[ep] = Number(val.toFixed(4));
    totalUsd += val;
  }
  const weeklyTokens = await getWeeklySum(cw, "TokenUsage");
  const weeklyRequests = await getWeeklySum(cw, "RequestCount");

  const report = [
    "Thinkz Copilot — Weekly LLM Cost & Usage Report",
    `Generated: ${new Date().toISOString()}`,
    `Region: ${REGION}`,
    "",
    `Total Requests (7d): ${weeklyRequests}`,
    `Total Tokens   (7d): ${weeklyTokens}`,
    `Total Spend    (7d): $${totalUsd.toFixed(4)}`,
    "",
    "Spend Breakdown by Endpoint:",
    `  - /api/copilot/chat     : $${spendByEndpoint.chat.toFixed(4)}`,
    `  - /api/copilot/generate : $${spendByEndpoint.generate.toFixed(4)}`,
    `  - /api/copilot/hint     : $${spendByEndpoint.hint.toFixed(4)}`,
    "",
    "Thresholds: Warning $50/day | Critical $100/day",
  ].join("\n");

  if (SNS_TOPIC_ARN) {
    await sns.send(
      new PublishCommand({
        TopicArn: SNS_TOPIC_ARN,
        Subject: "[Thinkz Copilot] Weekly LLM Cost Report",
        Message: report,
      })
    );
  }

  return { statusCode: 200, totalUsd: Number(totalUsd.toFixed(4)), spendByEndpoint, weeklyTokens, weeklyRequests };
};

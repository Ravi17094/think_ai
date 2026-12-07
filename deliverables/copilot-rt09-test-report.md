# Copilot integration test report — RT-09

## Local result

The latest backend Copilot gate passed locally: **192 tests passed, 0 failed, 0 skipped**. Every source file listed in `backend/scripts/check-copilot-coverage.js` met its configured line-coverage threshold. The reported average across those listed files was 99.04%; this is not a coverage figure for the whole repository or for mobile code. This run used local dependency copies, local PostgreSQL, and a client generated from the latest schema.

The database tests included concurrent rate-limit and daily-budget reservations and generated-client checks for both new quota models. They used rollback-only transactions or temporary schemas.

The gate includes a local PostgreSQL test for the TA grading HTTP route: a successful grade and audit record commit together, and an audit constraint failure rolls back individual and batch grades. This test uses a PostgreSQL-backed Prisma-shaped adapter rather than a generated Prisma client, and it removes its temporary schema.

The grading API validation and error handling changes were included in this gate. The mobile grading and forum screens were checked separately with focused component suites; the backend coverage figure does not include those screens.

The gate exercises the forum summarizer, private instructor drafts, TA grading flags and audit events, feedback, admin access, configuration validation, usage analytics, API behavior and WebSocket regressions. The tests include cache hit/miss/expiry behavior, thread-size checks, validation, access control, and duplicate feedback handling.

A local test generated Prisma Client 6.19.3 from the latest schema and verified configuration, quota models, feedback, and usage analytics in a temporary PostgreSQL schema. A separate PostgreSQL test verified concurrent rate-limit and token-reservation SQL. Both tests removed their temporary schemas. CI is configured to generate the client and run optional database tests, but the updated workflow has not yet run on GitHub.

## Database scope

Three tests used the local PostgreSQL server with isolated schemas and rollback-only transactions. They verified migration SQL, feedback ownership and uniqueness, configuration storage behavior through a Prisma-shaped adapter, and usage aggregation/export queries. The separate generated-client test used a temporary schema and removed it. None of these checks applied migrations permanently.

Many other tests use stubbed database services and a fake AI provider. Passing results do not establish live provider, Redis, production performance, device, or end-to-end behavior.

## Still required

- Run the updated workflow in GitHub Actions after delivery and verify its result.
- Apply the migrations using the team's approved deployment procedure and verify the deployed client.
- Verify real Redis cache behavior and latency, real AI-provider responses, mobile devices, and integrated learner touchpoints.
- Complete the remaining RT-09 cases and coverage review against the final integrated implementation, including functionality not yet present in this checkout.

No production service was changed by this local test run.

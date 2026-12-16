Thinkz AI — R-01 / TC-002: LLM Key Runtime Verification
Verification date: 15 December 2026  
Prepared for: Thinkz AI DevOps / QA Team  
Engineer: RK Reddy  
AWS region: ap-south-2 (Hyderabad)  
Status: Mock-mode technical verification passed; production acceptance pending.
1. Objective and scope
Verify AWS Secrets Manager integration, dummy LLM credential retrieval, mock response generation, authentication and authenticated Copilot HTTP streaming without using a paid LLM provider. This report supplements the existing 1 December 2026 `deliverables/llm-key-verify.md` report. The mock approach follows the reported team lead instruction to use dummy keys where needed; formal acceptance of mock testing in place of a real provider call remains pending.
2. Environment and configuration
Item	Verified or observed value
AWS host	ThinkzAI-Prod-App (`ip-172-31-2-82`)
Running container	`thinkz_backend_green`
Running image	`thinkz-prod-api:2e7dc3ce62084869b21bf5476794781f8d82f9c4-47084585374-1`
Secret ID	`thinkz/prod/copilot-llm-key`
Secret JSON field	`OPENAI_API_KEY`
Secret consumer	`backend/config/secrets.js` using AWS SDK for JavaScript v3
Credential type	Dummy/mock key; value intentionally omitted
Running container provider environment	`DEFAULT` (explicit mock mode was set only in isolated tests)
Local QA image	`thinkz-r04-pr102:local`
Local QA image ID	`sha256:15d7e7dfcb3adf5ec785de34921a506d6cd337e9a8a165b9d7d2a25f5250c93c`
Local QA platform	Docker Desktop, Linux engine 29.6.1, WSL 2
Local QA database	Temporary PostgreSQL 16 Alpine; internal Docker network
Local QA account	`copilot-qa@example.test`, Learner, ACTIVE; generated password not retained
Local provider	`COPILOT_PROVIDER=mock`; no external provider calls required
The original 1 December report documents IAM and KMS configuration. This follow-up confirms secret retrieval, not an independent re-audit of IAM exclusivity, KMS or rotation policy. The local image's source commit was not independently established; it is not the running production image.
3. AWS runtime evidence
Executed inside the running backend container using a separate Node.js test process. Secret values were not printed. The test explicitly selected mock mode and did not send a real LLM provider request.
```text
Container=/thinkz_backend_green Status=running
Container provider mode: DEFAULT
Expected secret ID configured: YES
AWS secret readable: PASS
Dummy key verification: PASS
Test provider: mock
Stream token count: 26
Mock LLM streaming: PASS
External LLM API calls: NONE
R-01 isolated mock test: PASS
```
Running HTTP endpoint checks:
```text
Health HTTP status: 200
Unauthenticated HTTP status: 401
Backend health: PASS
Copilot authentication: PASS
```
An authenticated request using an existing account returned login HTTP 200 and Copilot HTTP 403 (JSON response). A separate Node.js process confirmed the account role was Learner and its default Copilot permission was ALLOWED. The exact reason for the live HTTP 403 has not been established. A runtime RBAC override is a hypothesis, not a confirmed cause.
4. Isolated local QA evidence
The production EC2 host had only 334 MiB available RAM and 612 MiB swap in use, so the temporary QA database and route-level backend test were executed locally to avoid additional production memory pressure. The first QA registration attempt returned HTTP 500 because the minimal User table lacked `status`. Inspection of the local Prisma model confirmed `UserStatus` enum values ACTIVE and INACTIVE; the temporary schema was corrected with an ACTIVE default. The corrected test mounted the actual authentication and Copilot route modules, used real PostgreSQL account registration and login, and enabled the mock LLM provider. It did not start or verify the complete production server.
```text
Backend image verification: PASS
Isolated database: PASS
Corrected database schema: PASS
Prisma Connected Successfully
Test email: copilot-qa@example.test
Test password: Generated securely
LLM provider: mock
Registration HTTP: 201
Account role: Learner
Account status: ACTIVE
Dummy account creation: PASS
Login HTTP: 200
Authentication: PASS
Copilot HTTP: 200
Content type: text/event-stream; charset=utf-8
Stream token count: 28
Stream completed: YES
Stream errors: NO
Authenticated mock streaming: PASS
R-01 isolated HTTP test: PASS
===== R-01 QA TEST PASSED =====
===== CLEANUP TEMPORARY RESOURCES =====
thinkz-r01-db-7fb22cc5
thinkz-r01-net-7fb22cc5
Existing containers were not targeted.
===== EXECUTION FINISHED =====
```
5. Acceptance checklist
Criterion	Result	Evidence / limitation
Secret provisioned and configured	PASS	Expected secret ID confirmed
Backend SDK reads configured secret	PASS	AWS runtime retrieval successful
Dummy key recognized	PASS	Expected dummy value matched
Mock LLM response	PASS	26 streamed tokens on AWS in separate process
Running backend health	PASS	HTTP 200
Unauthenticated Copilot protected	PASS	HTTP 401
Local QA user registration	PASS	HTTP 201; ACTIVE Learner
Local QA authentication	PASS	HTTP 200
Local authenticated mock Copilot streaming	PASS	HTTP 200, SSE, 28 token events, done event, no error event
Temporary QA cleanup	PASS	Database and internal network removed
Running production authenticated Copilot streaming	BLOCKED	HTTP 403; exact cause pending
Real external LLM request returning HTTP 200	NOT TESTED	No authorized real provider credential used
Formal acceptance of mock substitution	PENDING	Team lead confirmation of revised acceptance criteria
Verification documentation	PREPARED	This report; repository publication pending
6. Safety and follow-up
No production user roles or passwords were changed by the verification scripts; no production redeployment or restart was performed. Normal authentication, request and audit logs may have been updated.
Local dummy credentials were generated for a disposable database. No production credentials, tokens or password hashes are included in this report.
No paid LLM requests were made by the isolated mock tests. AWS infrastructure and Secrets Manager retain their normal billing arrangements; this report is not a billing audit.
Node.js v20.20.2 emitted an AWS SDK warning about versions published after the first week of January 2027 requiring Node.js 22 or higher. Track the runtime upgrade separately; it did not fail this test.
Obtain an authorized test account and have the application owner inspect the live Copilot permission matrix and HTTP 403 response before changing any permission. Reverify authenticated streaming in the intended environment after an approved fix.
If the original real-provider criterion is retained, obtain a company-authorized LLM credential, configure it securely, and validate a real provider response within an approved budget. Do not replace the production secret without approval.
Publish this report as an update to the repository deliverable via the normal review workflow, preserving previous evidence.
7. Evidence and references
User-provided EC2 terminal output, 15 December 2026: secret retrieval, mock streaming, health, authentication and production HTTP 403 checks.
User-provided PowerShell output `Pasted text(20261215-144349).txt`, lines 347–410: corrected local QA execution and cleanup.
Existing 1 December verification report.
Deployed commit secret consumer, Copilot routes, and permission service.
8. Final disposition
PASS — AWS secret retrieval and isolated authenticated mock HTTP streaming. Documentation prepared. R-01 is technically verified within the isolated mock scope, but the original production/live-provider acceptance criteria are not fully met. Production HTTP 403 resolution, real provider testing (or formal waiver), and team lead acceptance remain outstanding. No claim of full production completion is made.
Team lead review: Pending  
Mock-scope acceptance: Pending  
Repository publication: Pending

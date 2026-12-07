# Cost implementation — 7 December 2026

## Scope and release boundary

Approved plan: establish evidence, remove empty delivery polling, reduce public catalogue reads, pause unattended report polling, batch analytics, separate housekeeping, inspect remaining consumers and verify usage after release. Worktree `artifacts/cost-release`, branch `codex/reduce-idle-database-cost`, starts from production4bee6a4. Unapproved Payload dashboard stays outside this release. No plan upgrade, provider purchase, destructive database cleanup or customer-email replay authorized by this change.

## Baseline

One-off read-only samples at12:38/12:41UTC: database12,574,720bytes; no other active sessions at those sample times; current queues empty; verification9sent; notifications6sent/3failed. Failed rows date21October–19November, not new pending backlog; preserve for reconciliation, do not replay blindly. Delivery run12:40:06.419–06.799UTC complete with both pending counts0. Product analytics261retained rows,0created during previous24hours. pg_stat_statements is not installed. This sampling does not establish historical query attribution or continuous absence of idle transactions.

Request-log sampling through existing Vercel CLI was denied with a paid-upgrade requirement. No upgrade made, no raw log data exported. Bot/route volume remains unquantified. Do not describe it as a proven source of the November invoice.

November invoice verified previously:181.15CU-hours/$19.20compute plus$0.03storage; total$19.23paid3December. Current controls: minimum0.25CU, maximum1CU, five-minute scale-to-zero, spending warnings$4/$5. Warning threshold is not a cap.

## Work ledger

- Baseline tools: read-only aggregate diagnostic and sanitized request-log summarizer added. No secrets/customer contents printed; no statistics reset or extension installed.
- Delivery: implemented860a54f and reviewed fixesd25248f;56targeted tests and TypeScript passed. Whole suite299passed before scoped daily-lock fixes; final suite to rerun after integration. Event mode publishes empty work events only after commit, checks stale admission using a real leased worker/persisted fresh health, follows stored retry times using durable steps, and retains30-minute recovery. Flag/key guards default to legacy10minutes. Daily maintenance uses independent lease/health row; fallback cleanup survives overlaps. Scoped review resolved all blockers. Actual new SQL also passed using development-only temporary tables, including lease separation and expired-confirmation eligibility. No production writes or customer email used in that integration check.
- Catalogue: design inspected. Existing per-request revision reads defeat fully cached browsing. Payload collection hooks occur before commit. Invalidation must happen after REST mutation resolves, including partially committed bulk failures. Late cache fill races require a hard time-bucket boundary; TTL/SWR alone is not a strict stale bound. RFQ intake must always use uncached authoritative catalogue.
- Catalogue/reporting: warm public catalogue reads use a release/database-scoped 60-second cache bucket. Completed REST mutations invalidate it; RFQ admission locks selected product/category rows and validates current publication/options within the enquiry transaction. Reports stop automatic refresh after five idle minutes and skip hidden tabs. Malformed/expired analytics requests are rejected before database-backed checks. Analytics retains its 1.5-second flush because a longer interval could lose impressions during navigation and distort CTR.
- Final verification: 314 tests and TypeScript passed. Independent static review resolved the publication race and SQL-harness blockers. The development SQL test passed inside a single rolled-back transaction with temporary tables and a restricted search path; no production/customer records or mail provider used.
- Released commit44ff548 as production deployment `dpl_4e6mhMYbdkgrUu8RwoUC3y7X9yRK`, https://el-amal-qwjy2d8c5-nour-abulnasrs-projects.vercel.app, promoted to https://www.al-amaleg.com. Production event flag enabled. Inngest sync returned Successfully registered/modified true. Public English/Arabic homepages and catalogues, English product cms-167 and quote route returned200; unsigned scheduler POST returned401. No customer test email sent during this release, and live event execution has not yet been independently observed.
-48–72hour usage comparison: pending external observation after release; never claim measured savings from code tests.

## Safety rulings

Preserve access controls, consent, request quotas, deduplication, provider idempotency, encrypted private files and expiry. A cache improves public display only; accepting an RFQ cannot trust a potentially withdrawn cached product. Post-commit invalidation plus bounded cache buckets offers bounded public-display consistency, not an absolute next-request guarantee for out-of-band scripts/in-flight fills; that distinction must be disclosed and tested.

## Remaining measurement

Compare Neon compute-hours per elapsed day over48–72hours after release, allowing for database activity from development verification. Record traffic and genuine RFQs alongside usage; do not extrapolate monetary savings from tests. Historic SQL attribution and bot-route volume remain unavailable on the current tooling. The30-minute fallback reduces scheduled checks from144/day to48/day compared with the prior10-minute schedule; this is a schedule count reduction, not a measured67% database bill reduction. Minimum compute and useful traffic can still incur charges. Rollback: disable DELIVERY_EVENTS_ENABLED, redeploy and sync Inngest to restore10-minute delivery polling. No schema migration was introduced.

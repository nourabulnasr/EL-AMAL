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
- Reporting/analytics/housekeeping: pending delivery task completion; no disabled analytics or security controls assumed as savings.
- Review, production build, staged rollout, provider sync and smoke checks: pending.
-48–72hour usage comparison: pending external observation after release; never claim measured savings from code tests.

## Safety rulings

Preserve access controls, consent, request quotas, deduplication, provider idempotency, encrypted private files and expiry. A cache improves public display only; accepting an RFQ cannot trust a potentially withdrawn cached product. Post-commit invalidation plus bounded cache buckets offers bounded public-display consistency, not an absolute next-request guarantee for out-of-band scripts/in-flight fills; that distinction must be disclosed and tested.

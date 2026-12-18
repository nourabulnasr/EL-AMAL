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

## Follow-up audit — 18 December 2026, Cairo

### Verified billing and usage

- Refreshed Neon billing: $8.67 accrued for1December–1January, not a paid December invoice. Organization usage panel showed81.66CU-hours; production detail subsequently showed81.94CU-hours (provider metrics update/delay), about82CU-hours overall,36.59MB production storage and1.11GB production network transfer. Production sizing remains0.25–1CU. Development last active11days ago. The $5 threshold explicitly allows projects and billing to continue beyond it; it does not stop charges.
- Vercel invoice history: $19.23 paid/invoiced3December for November usage. No separate paid Vercel hosting subscription shown; current team plan Hobby. Do not add Neon $8.67 again as a second Vercel resource bill: Vercel collects the Neon Marketplace invoice.
- Provider usage emails:7December12:41UTC $4.01/37.74CU-hours;14December12:41UTC $7.21/67.97CU-hours. Increment $3.20/30.23CU-hours over7days: about$0.46/day, versus November$19.23/30≈$0.64/day, about29% lower observed daily cost. Traffic is not normalized; no causal savings guarantee. A rough unchanged-activity month would be around$14–16, not a quote or cap.
- Resend existing account: transactional and marketing free subscriptions, no payment methods, no invoices. Usage screen0/3000monthly and0/100daily. No new test email sent by this audit.
- Google Ads account918-712-7088 still redirects to payment-profile signup; campaign not activated in our workflow. Approved draft budget remains100EGP/day combined; no new spend initiated. Other client accounts/bank charges were not inspected.
- No December Inngest/Namecheap/Resend invoice found in connected Nour Gmail. This is not independent proof of zero billing in another mailbox or account. Domain renewal and current Inngest plan still need account-specific verification.

### Operational and security findings

- Production deployment still qwjy2d8c5 / dpl_4e6mhMYbdkgrUu8RwoUC3y7X9yRK. Read-only aggregate SQL at13:53:50UTC: latest delivery complete13:30:04UTC,0pending verification/notification,0invalid indexes, no other connections in that point-in-time snapshot. Three failed notifications remain dated21October–19November. Reconcile with owner; do not automatically replay historical customer messages.
- Fresh npm audit on matching release lockfile:6affected dependency entries (2high,3moderate,1low),0critical. High entries DOMPurify and ws; other entries Monaco, Next.js, semver,minimatch. This reports affected package versions, not demonstrated exploitation. Assess actual use, update supported versions and rerun security/RFQ/permission regression before release. Saved raw advisory evidence: artifacts/dependency-audit-2026-12-18.json outside tracked source.
- Vercel account reports single-factor authentication and asks for authenticator setup by20January2027. Owner must configure authenticator/recovery-code custody. Automatic review rejected dismissing the setup prompt; navigated directly to invoices without altering authentication settings.
- Commercial-hosting decision is unclosed: live team is Hobby; current Vercel terms restrict Hobby to personal/non-commercial use. Owner must choose an appropriate commercial hosting arrangement. Pro currently starts$20/month plus applicable usage/taxes; no upgrade purchased. Compare migration total cost and maintenance before choosing solely on subscription price. References: https://vercel.com/legal/terms and https://vercel.com/pricing .
- Code integration gap: production cost fixes are only on codex/reduce-idle-database-cost; the main working review branch does not contain44ff548. Integrate reviewed technical fixes before any future release from the review branch, while keeping unapproved dashboard UI out of production. Existing next-env.d.ts user change remains untouched.
- Handbook/current-readiness and final-client-inputs contain old October statuses and historical contact destinations. Consolidate current owner guide/action register with latest Gmail recipient, deployed functionality, current limits and source revision; don't treat historical pending entries as new missing work.
- Existing-quotation global logical capacity is64MiB and format validation is not malware scanning. At3×10MiB per enquiry, two large enquiries nearly exhaust capacity. Decide operating capacity and scanning policy before paid acquisition increases uploads; any storage/provider change needs testing and an approved operating budget.
- Latest backup artifacts located are October6 and September29. They are historical encrypted local evidence, not proof of current automatic offsite backups or a recent restore test. Agree retention/key custody/destination and exercise recovery; current Neon production restore window shown6hours.
- External monitoring remains explicitly deferred. Internal healthy delivery is not independent website outage detection. No monitor or recurring automation activated here.
- Paid marketing still needs actual conversion IDs/labels, advertising consent, deduplicated confirmed RFQ/finalised-upload tracking, account diagnostics, controlled bilingual campaigns and real Keyword Planner forecasts. No conversion scaffolding or paid launch claimed.
- Further cost opportunity: measure public-route query/wake frequency, then evaluate longer public cache/snapshot reuse while preserving immediate post-mutation invalidation and transactional RFQ checks. Existing60-second cache can still wake PostgreSQL for intermittent traffic/bots. No measured attribution of current bill to bots or any individual route; don't cut protection or delivery reliability to force a price target.

### Acceptance limits

This audit does not constitute a penetration test, physical-device accessibility certification, new inbox-delivery acceptance, Google indexing confirmation, or a guarantee of future costs. Public SEO crawl result is recorded after completion below. No production feature/configuration changes, payments or customer notifications were made in this follow-up.

Completed public SEO crawl:384pages/384sitemap URLs,165product pages per language,169images,0covered issues. Includes canonical/hreflang/metadata/structured-data checks from the existing auditor, image responses, noindex guards and anonymous private-API denial. Report artifacts/project-review-seo-2026-12-18.json. This does not establish current Google indexing/rankings, rendered accessibility or field Core Web Vitals. Representative current mobile performance/accessibility and real RFQ/upload/recovery acceptance remain next verification tasks, not silently completed by HTTP checks.

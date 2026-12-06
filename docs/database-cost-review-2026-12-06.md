# Database cost review — 6 December 2026

The supplied November usage report showed $17.59, including $17.57 compute and $0.02 storage. It is an organization-level report, not a per-database allocation or proof of a payment transaction. Compute166.05CU-hours is consistent with a0.25CU database active for664.2hours. This is a consistency check, not measured attribution.

The deployed delivery function was configured every five minutes and queries the database even when queues are empty. That cadence can prevent a database with a five-minute idle suspend setting from sleeping. Code changes space runs to ten minutes without disabling mail, changing signing/access checks or weakening the existing15-minute complete-success health requirement. Concurrency1, retries2 and batch limit8 remain. Scheduled checks halve from288 to144/day. Actual dollar savings depend on automatic sleep, compute size, foreground traffic, development activity and other jobs.

Tradeoff: normal queue wait increases to up to ten minutes; nominal combined capacity falls from96 to48items/hour. Confirmation links expire one hour after issuance; queue backlog/retries reduce time remaining. A missed tick still fails new intake closed when health is older than15minutes. Do not extend health timestamps or silently disable delivery to reduce bills.

Neon console access stopped at Google passkey verification for the existing Nour account. Per-project consumption, minimum/maximum compute, suspend settings, spending alerts and paid-development activity are not yet verified or changed. No plan downgrade, database deletion or payment was performed. Further reduction requires this account access; do not claim measured savings before observing usage after release and scheduler sync.

Google Ads client account918-712-7088 still redirects to payment signup. The promotion currently displays spendEGP12,000/getEGP12,000, spend by4February2027; eligibility and terms apply. No payment profile, purchase, campaign activation or conversion verification was completed in this session.

Release gate: staged cloud build, promotion and Inngest production app sync must be verified separately. Publishing source alone does not prove the scheduler's registered cron changed.

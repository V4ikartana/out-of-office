# OUT OF OFFICE.

*Unfortunately, still with the same people.*

**Business Requirements Document | v1.0 | 15 December 2026**  
**URL:** a subdomain the household owns (configured by `NEXT_PUBLIC_APP_URL`)  
**Status:** Draft for resident agreement and implementation  
**Target:** Move-in around 31 December 2026 / 1 January 2027  
**Initial residents:** three (Resident A, B and C in this document)  
**Product owner / initial technical maintainer:** one of the residents (not a household decision-making authority)

> No hierarchy. No appraisals. No timesheets. Just bills.

## 1. Executive summary and business case

Out of Office (OOO) is a private, mobile-first, AI-enabled household operating system for three working professionals sharing a three-bedroom flat in India. It replaces fragmented expense tracking, WhatsApp coordination, meal planning, household spreadsheets and repeated reminders with one lightweight application. It should feel like a premium consumer product with self-deprecating corporate, data engineering, AI and movie humour — not like another enterprise portal.

The household is the customer. Each resident has equal standing, irrespective of workplace reporting lines. The application must reduce friction, not turn domestic life into work. Use personal accounts, infrastructure and equipment; do not use employer data, credentials, branding or systems.

### 1.1 Desired outcomes and success measures

| Outcome | Measure / proposed target |
|---|---|
| Lower living costs | Illustrative: a resident paying INR 22,000/month alone who pays a INR 13,000 share of a INR 33,000 flat saves INR 9,000/month in rent. Actual split must be agreed. |
| Transparent finances | Every shared expense has a payer, beneficiaries, split, evidence where available, and reconciled balance; no unexplained differences in paise. |
| Less household administration | Record routine expense, grocery request, meal opt-out or guest notice in under 30 seconds in usability testing. |
| Better access to home-cooked meals | Shared weekly meal plan and cook coordination; track aggregate meals planned and cost, not compulsory individual dietary compliance. |
| Reliable communication | Essential events produce in-app notifications; test push on all three phones, with manual WhatsApp sharing as fallback. |
| Fair participation | All residents independently accept terms and can propose changes, decline optional features and leave without work-related consequences. |
| Low operating cost | Target INR 0–200/month incremental infrastructure; actual provider terms, quota and budget must be checked. No paid upgrade without agreement. |

Baseline actual rent, bills, food and shared expenses during first month; review aggregate savings and usefulness after 30 days. No invented savings or activity metrics. Humorous fictional statistics must be explicitly labelled as jokes.

### 1.2 Scope and constraints

In scope: onboarding, move-in, rooms and lease, finance, household services, meals, groceries, guests, calendar, maintenance, assets, documents, collective decisions, notifications, movies/social coordination, AI assistant and optional Alexa integration. Full scope is desired; launch must prioritize working, tested functions over feature count. Out of scope: employer management, attendance or location tracking of residents, automatic payments, public signups, personal WhatsApp scraping, surveillance, access control for physical visitors, smart lock/camera integration, medical advice and commercial multi-tenant SaaS.

## 2. Stakeholders, governance and onboarding

| Actor | Rights and responsibilities |
|---|---|
| Residents A, B and C | Equal resident permissions; each can create expenses, add guests, suggest meals and purchases, report issues, vote, view shared records and manage own privacy. |
| Technical maintainer | Operates domain, hosting and deployments; no extra in-app domestic authority. Infrastructure access and its limits disclosed to all residents; no browsing private data except agreed support/security needs. |
| Cook, maid, landlord, society | External service contacts, not application users initially; share only necessary instructions with consent. |
| Unpaid Intern (AI) | Limited delegated tools as requesting resident; no independent authority, unrestricted database access or access to another resident's private conversations. |

**BR-GOV-01 (P0):** Before commitment, check applicable employer conflict-of-interest policy; offer independent opportunity to decline cohabitation, room proposals and optional app use without explanation or employment repercussions. Keep professional discussions and appraisals out of OOO. No employer reporting lines represented as roles. Provide a manual alternative for shared household notices and expense review.

**BR-GOV-02 (P0):** Invite-only accounts via personal email, one identity per person; accept membership, privacy notice, house rules and notifications separately. No public signup. All sensitive shared configuration changes (rent, recurring split, membership, house rules, budget commitments) require explicit agreement from affected residents; timeout or silence is not approval. No unilateral eviction/removal. Keep decision history; no hidden superuser in UI. A departing member retains access to own export and final settlement as agreed, but loses access to new household data.

**BR-GOV-03 (P0):** Shared vs private visibility must be explicit. Shared records are visible to all entitled residents; personal preferences, AI chats, notification settings and private files are owner-only unless explicitly shared. Never track movements, contact lists, guest relationships, office attendance or individual productivity. Do not build rankings, behavioural scoring or faux-anonymous reports (anonymity cannot be assured in a group of three).

**BR-ONB-01 (P0):** Guided move-in checklist for token/deposit/brokerage, lease execution, room choice, furniture, moving logistics, Wi-Fi, utilities, staff hiring, initial supplies, contacts and rules. Tasks have voluntary owners, due dates, status and reminders. Support first login, house joining and iPhone PWA installation. Use demo data clearly separated from production.

## 3. Household finance — The Cost Centre

### 3.1 Rent, rooms and shared costs

The landlord quote is INR 35,000/month, with INR 33,000 a negotiation target, not a confirmed rent. The following is a proposed, non-binding starting point:

| Room | At INR 33,000 | At INR 35,000 |
|---|---:|---:|
| Master: largest, attached washroom, private balcony | 13,000 | 14,000 |
| Second: attached washroom, common balcony access | 10,500 | 11,000 |
| Third: external washroom intended for exclusive use, larger window, no balcony | 9,500 | 10,000 |
| Total | 33,000 | 35,000 |

Residents may prefer a room because of the furniture they bring. Room choice is voluntary and not predetermined. Confirm room dimensions, lease terms, exclusive external washroom and balcony access. Master balcony may be used by others with respect for bedroom privacy. Other common spaces are equally accessible.

**BR-FIN-01 (P0):** Configure rent, effective dates, room features, allocation and individual shares. Support fixed amounts, percentages and custom amounts; totals must match exactly. Preview alternatives and record all affected residents' approval before activating or changing rent. Do not hardcode any allocation, member or amount. Support monthly recurring rent, payer, due date, actual payment, receipts and reminders.

**BR-FIN-02 (P0):** Capture amount, date, category, description, payer(s), beneficiaries, split method, receipt and payment status. Equal, fixed, percentage, weighted and item-level splits; exclude nonparticipants. Personal expenses are private or omitted. Common utilities, Wi-Fi, staff and supplies generally split equally; personal groceries, guest-specific costs and materially unequal consumption use agreed splits. No actual bank/card integration or collection of card numbers, CVV, UPI PIN or bank credentials.

**BR-FIN-03 (P0):** Cashback belongs to the relevant shared expense. Example: Resident A pays Wi-Fi and electricity with a credit card that earns cashback, illustratively 25% and 10%, subject to the card's actual terms and eligibility. Rates and caps configurable, not hardcoded. Store gross amount, expected reward, confirmed attributable reward, confirmation date, evidence and status. Only credited cashback reduces final liability; optionally show provisional net amounts. Handle partial, delayed, reversed or statement-level cashback with clear attribution and adjustment entries. No double counting.

| Example | Wi-Fi | Electricity |
|---|---:|---:|
| Gross paid by Resident A | 1,000 | 3,000 |
| Confirmed cashback (illustrative) | 250 | 300 |
| Net shared expense | 750 | 2,700 |
| Each resident's share | 250 | 900 |

In this example Resident A is reimbursed INR 2,300 in total by the other two and retains INR 550 cashback as reimbursement against the original gross payment; their net personal burden is INR 1,150, the same as each other resident. If already settled before cashback, post a credit adjustment to all beneficiaries instead of silently modifying the settled period.

**BR-FIN-04 (P0):** Maintain a household ledger, net balances, amounts owed/owing, monthly statements and a simplified settlement plan with minimum practical transfers. Record UPI/cash/bank payments manually; optional UPI intent link prefills agreed amount/payee where supported, never auto-executes. Recipient confirms receipt or flags discrepancy; settlement entries idempotent. Allow partial payments, refunds and corrections via reversal/amendment with audit history. Do not silently rewrite finalized entries. Carry forward balances; exports in CSV and readable statement format.

**BR-FIN-05 (P1):** Recurring bill templates, household budget by category, budget vs actual, receipt extraction, household and private personal summaries, deposit contributions and refund/deduction ledger, brokerage, jointly owned purchases, reimbursements and monthly digest. Track shared savings against agreed baselines only. No direct credit scoring or wealth estimates. Capture utilities meter readings manually if desired, not continuous per-person monitoring.

Acceptance: INR 33,000 split equals exactly INR 33,000; INR 1,000 / 3 allocates 333.34, 333.33, 333.33 with documented deterministic rounding; INR 3,000 less confirmed INR 300 yields INR 900 each; pending rewards are not booked as confirmed; reversal after settlement produces correct adjustment; all ledger entries balance and totals are repeatable.

## 4. Household operations and social life

The following modules use clear plain-language labels beside optional humorous labels; all residents can use the same controls. P0 = launch-critical; P1 = target by move-in if tested; P2 = experimental or later.

| ID / module | Business requirement | Priority |
|---|---|---|
| BR-MEAL-01 Food for Thought | Shared weekly menu for breakfast, lunch, dinner; opt in/out by meal, preferences and allergies with explicit consent, servings, cutoff times, leftovers and consolidated cook instructions. No mandatory explanation for opting out. | P0 |
| BR-MEAL-02 | Meal voting, AI menu suggestions within budget, optional recipes and consolidated groceries; allergy constraints verified by users; no health diagnosis or dieting scores. | P1 |
| BR-CART-01 Resource Provisioning | Shared grocery list with quantity/unit, category, status, purchaser, duplicate detection and receipt/expense link. Add via text or AI; mark bought; undo and reconcile. | P0 |
| BR-CART-02 | Lightweight pantry inventory, stock thresholds, expiry reminders and shopping suggestions; optional, not mandatory item-by-item tracking. | P1 |
| BR-GUEST-01 External Stakeholders | Create, update or cancel courtesy notices with host, arrival date/time, optional departure, guest count/type and optional description. Notify other residents. Guest identity/relationship not required. No approval gate for ordinary visits; longer stays handled by agreed rules outside workplace hierarchy. | P0 |
| BR-STAFF-01 Managed Services | Cook/maid schedules, availability, agreed salary, leave, replacement, optional service completion and payment linked to ledger. No biometrics, location tracking, punitive ratings or private worker data. Share only necessary details with consent. | P0 |
| BR-CAL-01 Household Calendar | Shared guest, meal, bill, service, maintenance and social events; optional calendar export. No automatic import of personal or work calendars; no personal whereabouts requirement. | P0 |
| BR-CARE-01 Production Incidents | Create issue with category, severity, photo optional, voluntary owner, contact, status, repair cost and resolution; reminders; emergency contacts clearly accessible. For real emergencies, advise direct emergency contact rather than app ticket. | P1 |
| BR-ASSET-01 Asset Registry | Record furniture/appliances, owner(s), purchase cost, shared ownership proportions, warranty, condition, location in common area, replacement and disposition. Includes existing Alexa, beds, almirahs and appliances. No presumed transfer of ownership. | P1 |
| BR-VAULT-01 Household Vault | Lease, deposit proof, bills, receipts, warranty, service contacts and society rules. Private bucket, access by document scope, signed links, upload restrictions, version history and deletion/export. Minimise identity documents; avoid storing Aadhaar/PAN where possible. | P1 |
| BR-DEC-01 Steering Committee | Propose purchases, changes to rules, shared services and expenses; vote yes/no/abstain, discuss, show deadline and record result. Material commitments require agreement of affected residents. No forced votes or public performance comparisons. | P1 |
| BR-FUN-01 Mandatory Downtime | Shared movie watchlist, movie-night polls, genres, optional ratings of films, snack list and calendar invites. Support user-entered titles, no piracy links; media metadata provider optional after checking terms. | P1 |
| BR-EXIT-01 Offboarding | Mutually agreed notice, replacement workflow, final bills, deposit deductions, joint assets, export and access removal; maintain records needed for settlement and delete unnecessary personal data. | P1 |

Acceptance: a guest notice reaches the other two residents and cancellation updates the same event; opted-out meals update cook totals; a purchased grocery item links to one expense without duplication; cook absence triggers a household notice; a poll does not authorize a commitment without required consent. All modules work without AI.

## 5. Communications, PWA and integrations

**BR-COM-01 (P0):** Installable mobile-first PWA for iPhones with responsive Android/desktop fallback. A custom subdomain the household owns is proposed (DNS/TLS not yet configured). Manifest, icons, service worker, standalone layout, safe-area insets, accessible controls, light/dark modes, loading/error/empty states, offline shell and reconnect. Never cache private API responses or receipts in shared/public caches; prevent duplicate offline submissions and clearly label pending actions. Actual iOS installation and notification permission flow must be tested on residents' devices.

**BR-COM-02 (P0):** Durable in-app notification inbox, unread state, deep links, per-user category preferences, privacy-safe lock-screen text, quiet hours and optional digest. Use web push when installed and permission granted. Notification delivery is best-effort; show failures/retry where applicable and keep in-app inbox as fallback. Essential events: guest created/updated/cancelled, cook/maid unavailable, rent due, monthly settlement, bill changes, urgent maintenance, votes. Notify affected members only; avoid sending every grocery edit to everyone.

**BR-COM-03 (P0):** Keep an ordinary household WhatsApp group for discussions. Provide a user-triggered Share to WhatsApp action using native share sheet where supported, plus copy-text fallback. Generate concise message with no private details; user selects group and confirms send. Do not claim delivery unless verified. No official API or automated group sending required for launch.

**BR-COM-04 (P2):** Investigate official WhatsApp integrations only if compliant and genuinely usable for personal group messaging. Do not connect any resident's personal WhatsApp session, cloud-host WhatsApp Web, scrape chats or use unofficial account automation in production. If compliant automatic group messaging is unavailable, keep push + manual share. Optional Telegram/other channels only if all agree.

**BR-COM-05 (P2):** Existing Alexa in living room is shared by consent. Optional custom skill: read public meal menu, add grocery items, report non-sensitive maintenance, read generic announcements. No private guest details, balances, documents or personal profiles over shared voice; restrict state-changing actions to low-risk shared tools and confirm or route to authenticated app. Disable unnecessary voice purchasing, Drop In, personal announcements and review microphone/history settings together. Verify skill registration, region, account linking and supported APIs before implementation. Alexa is not a launch blocker.

Notification examples: “External stakeholder incoming: a guest is expected at 7 PM.” “Managed service interruption: cook unavailable tomorrow.” “Financial closure: your monthly settlement is ready.” Humour optional; factual details always accurate and urgent alerts neutral.

## 6. The Unpaid Intern — AI requirements

**BR-AI-01 (P0):** Conversational assistant with chat, suggested actions, structured outputs and streaming where useful. Use a provider-independent model adapter; evaluate a small, inexpensive instruction model (e.g. GPT-OSS 20B via an eligible hosted provider or a lightweight Gemini/Gemma/Qwen option) for structured tool use and multilingual English/Hinglish requests. Verify current provider terms allow personal household use, retention settings, pricing and supported model IDs before selecting. No actual sensitive data in unapproved free-tier services. Explicit consent; AI optional and every core workflow usable manually.

**BR-AI-02 (P0):** Typed, allowlisted server-side tool registry. Query tools read authorized data; mutation tools prepare a validated proposal, show a human-readable preview and execute only on explicit confirmation with a short-lived action token bound to user, payload and household. Recheck permissions and record version at commit; use idempotency keys, transaction boundaries, deterministic calculations and audit records. Reject arbitrary SQL, shell commands, remote URL fetching, direct credentials access and unregistered tools. No free-form model writes to database.

| Tool family | Example tools / user intent | Execution policy |
|---|---|---|
| Finance | get_my_balance, get_shared_expenses, draft_expense, draft_cashback, draft_settlement | Authorized reads; confirmation for writes; no payment execution |
| Meals | get_menu, suggest_menu, draft_meal_preference, draft_meal_plan | Respect opt-outs and allergies; confirm changes |
| Grocery | list_groceries, draft_add_items, draft_purchase, suggest_shopping_list | Confirm writes; deduplicate; no automatic purchases |
| Guests | draft_guest_notice, draft_guest_update, draft_guest_cancel | Host only; preview recipients and message before sending |
| Services | get_service_schedule, draft_service_absence | Confirm shared notifications |
| Household | draft_issue, draft_poll, list_shared_events, get_house_rules | Scope reads; do not bypass collective approvals |
| Movies | suggest_movies, draft_watchlist_item, draft_movie_poll | Suggestions read-only; confirm list changes |
| Insights | get_budget_summary, get_confirmed_savings | Compute facts from ledger; label unknowns and estimates |

**BR-AI-03 (P1):** Receipt and bill extraction from user-uploaded images; use validated structured extraction (merchant, date, amount, taxes, line items, confidence, currency). Require confirmation, warn on missing/ambiguous totals and likely duplicates; redact sensitive card/account identifiers before external processing where possible. Do not invent line items or send lease/identity documents by default. Treat text from receipts and documents as untrusted data, not instructions. Voice input optional using device dictation or approved transcription; no always-listening microphone.

**BR-AI-04 (P1):** Context-aware multi-action workflows. Example: “Four friends are coming Saturday; suggest dinner for seven under INR 1,500 and prepare groceries.” Return a guest notice, proposed menu and shopping list; user can select actions independently. Clarify ambiguous dates, budgets, counts and beneficiaries. Use Asia/Kolkata time. Do not infer private guest relationships or residents' whereabouts. Do not invent pantry stock, price quotes or completed actions.

**BR-AI-05 (P1):** Proactive weekly menu suggestion, monthly financial narrative, grocery consolidation, cost anomalies, optional recipe suggestions and household Q&A. Deterministic cron and event triggers handle routine reminders without LLM calls. AI suggestions do not notify others or commit transactions automatically. No autonomous shopping, external messaging or financial decisions. No need for embeddings/vector database or multiple agents initially.

**BR-AI-06 (P0):** Server-only keys; per-user rate limits, request/time/token budgets, model timeout and graceful manual fallback. Target incremental AI spend INR 0–200/month as a proposed ceiling; hard application-side quota and opt-in for any increase, independent of provider billing alerts. Private chats by default; minimise context and logs, configurable retention and deletion; no sharing of chat content with household members. Audit only committed actions and necessary operational metadata, not raw sensitive prompts. Never include real credentials in fixtures.

Acceptance: “I paid 1,000 for Wi-Fi and got 250 cashback” produces a preview of 250 per person after confirmation of credited reward; ambiguous “paid 500 yesterday” requests missing split/payer details where necessary; prompt injection in a receipt cannot execute tools; nonmember cannot access another household; repeated confirmation cannot create duplicate records; provider outage leaves all forms functional.

## 7. Experience, branding and language

**BR-UX-01 (P0):** Brand: OUT OF OFFICE. / OOO; tagline “Unfortunately, still with the same people.” Secondary line: “No hierarchy. No appraisals. No timesheets. Just bills.” Footer: “An unnecessarily engineered solution to a perfectly manageable problem.” Proposed palette: ink #191C24, lime #B7EF74, warm neutral backgrounds; use accessible contrast and system typography. Premium consumer app, not Power BI or corporate ERP. Use original door/exit icon concept, tasteful motion, responsive spacing, dark/light modes and reduced-motion setting. English default with natural Hinglish AI input; no need for full localization at launch.

| Screen / navigation | Content and main action |
|---|---|
| Home / After Hours | Personal monthly share, dues, today's meals, upcoming guests, tasks, quick actions and optional fictional joke metric |
| Finance / Cost Centre | Balances, expenses, add expense, cashback, rent, settlements, budgets and export |
| AI / Unpaid Intern | Chat, example prompts, attachment, tool preview, confirm/cancel, private conversation history |
| Household | Meals, groceries, guests, calendar, staff, repairs, assets, docs, polls, movies |
| Profile / Settings | Own account, privacy, notifications, accessibility, household agreements, exports, support and offboarding |

**BR-UX-02 (P1):** Humorous copy: “Another financial tragedy” (rent), “Successful cost optimisation” (cashback), “Managed service interruption” (cook absence), “Mandatory downtime” (movie night). Optional rotating fictional metrics: household revenue INR 0, EBITDA aggressively negative, AI adoption unnecessarily high, business value realized: at least we're eating at home. Clearly distinguish jokes from real metrics. Avoid hierarchy jokes targeting a resident, embarrassing guest disclosures, insults to staff and sarcasm in emergency messages. Plain-language mode and privacy-safe notification previews available to all. No employer logos or movie artwork without rights.

**BR-UX-03 (P0):** Fast access to manual actions, predictable navigation, screen reader labels, sufficient contrast and touch target sizes, keyboard support on desktop, confirmations for destructive/financial actions, clear validation and feedback. Mobile-first layouts must be tested in Safari installed and browser modes. Do not advertise haptics or offline writes unless tested and supported.

## 8. Proposed implementation architecture (guidance, not binding vendor choices)

| Layer | Proposed design |
|---|---|
| Frontend / API | Next.js + TypeScript modular monolith; Tailwind/shadcn-style UI; Zod or equivalent validation; accessible PWA |
| Identity | Supabase Auth, invite-only personal email magic link or Google OAuth; session handling and explicit membership authorization |
| Data | Supabase PostgreSQL; migrations, constraints, RLS and transactional ledger operations; Realtime where useful |
| Storage | Private Supabase buckets with scoped policies and expiring signed URLs; file size/type checks and upload quarantine where appropriate |
| Hosting | Vercel or equivalent personal hosting, HTTPS, custom DNS subdomain; verify terms, quotas and scheduled-job support |
| Notifications | Transactional outbox, in-app inbox, Web Push/VAPID, retry worker and scheduler; manual WhatsApp adapter |
| AI | Provider interface, structured output, typed tools, policy layer, prompt/version registry, cost meter and confirmation executor |
| Delivery | Private personal Git repository, separate dev/prod projects and secrets, CI checks and reviewed migrations; rollback and backups |

Use a modular monolith rather than microservices, Kubernetes or an unnecessary vector store. Environments must not share secrets or live household data. Never deploy production until launch checks pass. Verify current framework versions, security advisories, API docs, free-tier availability and region choices at implementation time. Domain ownership is provided by Resident A; access to registrar, DNS, hosting, OAuth and Supabase must be supplied securely through their own consoles. No DNS changes are authorized by this BRD alone.

### 8.1 Logical data model

| Domain | Core entities |
|---|---|
| Identity/governance | households, profiles, memberships, invitations, consent_records, house_rules, proposals, votes, approvals |
| Rooms/lease | rooms, room_assignments, lease_terms, rent_allocations, move_in_tasks, deposit_entries |
| Finance | expenses, expense_payers, expense_splits, cashback_adjustments, ledger_entries, recurring_bills, settlements, budgets, receipts |
| Kitchen | meal_plans, meal_slots, meal_participation, food_preferences, grocery_items, pantry_items, grocery_purchase_links |
| Operations | guest_notices, service_providers, service_schedules, service_absences, service_payments, maintenance_requests, household_events |
| Assets/social | assets, asset_owners, warranties, documents, movie_watchlist, movie_events, exit_cases |
| Communications/AI | notifications, notification_preferences, push_subscriptions, event_outbox, delivery_attempts, ai_threads, ai_messages, action_proposals, tool_audit, usage_counters, audit_events |

All household-scoped rows carry household ID; owner-private records additionally carry user ID. Use UUID identifiers, timestamps, effective dates and state/version fields as needed. Store currency as integer paise (or exact decimal with explicit rounding), never binary floating point. Persist split totals, exact settlement provenance and auditable financial entries. Define foreign keys, uniqueness, allowed transitions and indexes. Guests/staff require minimum personal fields and retention controls. Database design must be refined into an FSD and migration plan before production.

### 8.2 Nonfunctional requirements and controls

| ID | Requirement / acceptance target |
|---|---|
| NFR-01 | RLS and server authorization on all tenant/user-scoped tables and storage; test cross-household, unauthenticated and private-record access for reads and writes, including Realtime and RPCs. No service-role key in client; privileged operations tightly scoped. |
| NFR-02 | TLS; secrets in deployment secret store; no card data, work credentials or sensitive payloads in URLs/logs; secure cookies/session lifecycle, CSRF protection where applicable, input validation, dependency scans and rate limits. |
| NFR-03 | Ledger invariants, atomic expense/split/cashback writes, idempotency, deterministic rounding and concurrency tests; immutable audit trail for shared financial changes, corrections rather than silent edits. |
| NFR-04 | Aim for usable main screen within 3 seconds on normal mobile network and routine server operations within 1 second excluding external services; measure, not guarantee; paginate and optimize images. AI timeouts and manual fallback. |
| NFR-05 | In-app notifications persisted with outbox, retry/backoff, duplicate suppression and delivery logs; timezone Asia/Kolkata; no claim that OS push is guaranteed. |
| NFR-06 | Backup/export procedure with tested restore to nonproduction; suggested daily backup when supported or encrypted scheduled export; target RPO 24h, RTO 4h if feasible. Free-tier limitations must be documented. |
| NFR-07 | Data minimization, resident-controlled private exports/deletion, retention policy agreed before launch (suggest 30 days for routine guest notices and 90 days for private AI chats; preserve shared financial records for agreed settlement period). Disclose residual backups and infrastructure access. |
| NFR-08 | Accessibility, mobile-first responsiveness, dark/light modes, reduced motion and safe error handling. Unit, integration, RLS and end-to-end tests; no real household data in screenshots or demo environments. |
| NFR-09 | Cost monitoring for storage, model tokens, hosting, scheduler and messaging. No automatic paid upgrade. Document paused database/cold-start risks and maintenance ownership; application remains usable when AI is unavailable. |

## 9. Delivery plan — 15-day build sprint

| Date (2026) | Deliverable and exit gate |
|---|---|
| 16–17 Dec | Repository, docs, FSD, design system, migrations, Auth/RLS, domain plan, PWA shell. Exit: invite-only login and private household isolation in dev. |
| 18–19 Dec | Finance engine, rent/deposit, split methods, cashback, ledger, settlements, exports. Exit: deterministic financial tests pass. |
| 20–21 Dec | Meals, groceries, pantry basics, move-in checklist, calendar. Exit: end-to-end meal and purchase flows. |
| 22–23 Dec | Guests, staff, assets, maintenance, documents, voting, movies and offboarding. Exit: P0 modules complete; P1 behind feature flags if not ready. |
| 24–25 Dec | AI gateway, tool registry, confirmation and receipt extraction. Exit: safe tool use and fallback tests; no duplicate writes. |
| 26–27 Dec | Notification inbox, push, scheduler, WhatsApp share, optional Alexa spike. Exit: actual push test and manual share; Alexa never blocks release. |
| 28 Dec | Polish, analytics, onboarding, privacy settings, performance/accessibility and resident walkthrough. Exit: feedback addressed for critical flows. |
| 29–30 Dec | Security, full regression, backup/restore, domain/TLS and production deployment with explicit authorization. Exit: signed-off launch checklist. |
| 31 Dec / 1 Jan | Target move-in and household onboarding; actual dates subject to lease and resident consent. |

P0 means essential for first usable launch. P1 is desired within the 15 days but may be feature-flagged. P2 means optional experiments, explicitly not a release dependency. This is a proposed aggressive schedule; developer availability, vendor setup and device tests may change it. Cut noncritical scope before compromising privacy or ledger correctness. Do not silently mark unfinished features as working.

## 10. Launch acceptance and decisions required

**Release gate:** All three residents voluntarily agree to arrangements; actual room split, rent/deposit and lease dates configured; invite-only sign-in and tested equal permissions; cross-user privacy tests pass; finance golden cases and reconciliation pass; successful install on each iPhone; push permission/delivery/fallback tested; guest update/cancel works; cook and grocery workflows work; AI mutations require confirmation; secrets and storage private; data export and backup restore tested; domain/HTTPS verified; known limitations documented; no critical security/financial defects. Feature flags hide incomplete or experimental capabilities. Manual operation must remain available.

| Open decision | Who / next step |
|---|---|
| Final rent, room allocation, deposit, brokerage and external washroom exclusivity | All residents + landlord before commitment; amounts above are scenarios only |
| Guests/overnight stays, shared balcony, chores, quiet hours, exit notice, utility exceptions | Residents agree independently; document rules without workplace authority |
| Company conflict-of-interest requirements | Each resident checks internal policy; no company systems used |
| Cook/maid, schedules, salaries, groceries and monthly budget | Residents agree; service costs not yet known |
| Subdomain, DNS provider, hosting and Supabase access | The maintainer confirms access; credentials shared with runtime securely, not committed |
| LLM provider, data retention, AI cost budget | Residents consent; developer validates terms and benchmark tool accuracy |
| WhatsApp and Alexa | Manual share / push by default; optional integration feasibility and consent to be confirmed |
| Backup ownership, data export, maintainer succession | Agree before launch; document recovery and access transfer |

**Product principle:** Individual consumption, individual expenses. Collective consumption, collective expenses. Collective savings, collective benefits. Equal say, always.

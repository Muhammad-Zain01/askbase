# Supabase tools • customer gateway v1

**Release check still open.** Use a disposable environment for evaluation. The handler and SQL can run locally under test roles. The Edge runtime, driver, project permissions and network path must be proved in your own staging environment before enabling production use. AskBase disables this connector by default.

A connection is one hosted project, one database, one restricted identity and the business schema `askbase`. The project operator owns the installation. AskBase receives an integration identifier and one dedicated integration secret. It never needs an OAuth account, project API key, service-role secret, database password or management token. The project bears its database, function invocation and network costs. Ordinary model usage still applies.

## 1. Decide what the role can do

Use an isolated staging project with permission to manage schemas, non-owner roles, policies, function code and secrets. Have the database administrator review the **entire** bundle first. Back up existing objects, ownership, grants, policies and data. Record how to restore them. Do not run these scripts in the AskBase application database.

- Run `install.sql` once using the intended schema owner. It accepts an existing `askbase` only when owned by that operator. It adds a private receipt table, row policies and a restricted `askbase_gateway` NOLOGIN role. A name conflict stops the transaction. Do not drop an existing schema or role to clear an error.
- The gateway principal must own no targets, have no role memberships, no schema creation, no superuser, replication, role creation, database creation or RLS bypass. Audit privileges inherited via PUBLIC, including functions and future default grants. Remove excessive access before proceeding. Do not expose the schema through the Data API for this connector.
- For existing data, keep the original tables in place. Expose reviewed, bounded projections through `askbase`. Grant only needed columns and sequences. Review each row policy as the effective role. Prefer invoker views when underlying permissions allow. For mediated access use an isolated owner with only the minimum underlying privileges, a fixed search path and fully qualified dependencies. Inspect triggers, default expressions and every callable function. No external side effects, dynamic SQL, overloaded RPCs, foreign tables or privileged general-purpose routines.
- One connection identity should serve only one organization. For additional bindings provision independent restricted identities, grants and row policies. Never share an identity across businesses. Test the same queries as each identity and prove negative access directly. The role check in code cannot audit every ambient privilege or verify business-level separation. Stop if isolation is in doubt.

Optional templates are independent transactions. Apply only the files you have reviewed and need. Repeating a script stops at a naming conflict. They install no sample business records.

| File | Objects and access |
| --- | --- |
| `leads.sql` | Insert contact and topic into `leads`, return a generated reference. |
| `complaints.sql` | Insert category and description. Status defaults to open. Select reference and status, update status only. Omit the update grant and rule if staff do not need it. |
| `appointments.sql` | Adds `slots`, a dedicated NOLOGIN owner, a future availability view and a restricted definer function. Gateway can read the view and execute `reserve_slot(text,text)`. Only one concurrent reservation can obtain a slot. Operator loads slots separately. This does not update a calendar or verify email ownership. |

The starter SQL leaves the role unable to log in. For hosted staging the customer operator must separately authorize and provision secure login for that exact restricted principal, with the same checked privileges, using the project's supported connection method. A privileged login that switches role is unsuitable. Verify TLS, current user and database using the intended endpoint. If a restricted login or role creation is unavailable, stop here. Never supply a privileged fallback.

## 2. Bind the function

Use the organization ID shown in Settings → Integrations → Connect Supabase. Choose a unique integration identifier of 3–64 letters, digits, underscores or hyphens. Provision a separate integration secret in the customer's secret manager using `ab1_` followed by 64 random lowercase hexadecimal characters. Use distinct values for every binding. Do not commit secrets, put values in command history or forward request headers to logs.

Resolve approved object identities **in the target database**. For the optional templates, run only the applicable lookups.

```sql
select 'askbase.complaints'::regclass::oid::text;
select 'askbase.available_slots'::regclass::oid::text;
select 'askbase.reserve_slot(text,text)'::regprocedure::oid::text;
```

The Edge Function reads the customer-managed `ASKBASE_BINDINGS` secret as a JSON array. Replace every placeholder below. OIDs are decimal strings and must be refreshed on recreation or restore. A rule authorizes one operation. Start with `"rules":[]` to test an empty installation. The following example assumes complaints and appointments.

```json
[{
  "org": "<AskBase organization ID>",
  "project": "https://<20-character-project-ref>.supabase.co",
  "database": "<database name>",
  "binding": "<integration identifier>",
  "secret": "<dedicated integration secret>",
  "role": "askbase_gateway",
  "dsn": "<TLS connection string for that principal only>",
  "rules": [
    {"id":"<complaints OID>","name":"complaints","revision":"1","action":"insert","inputs":["category","description"],"outputs":["reference"],"public":true},
    {"id":"<complaints OID>","name":"complaints","revision":"1","action":"update","inputs":["status"],"filters":["reference"],"outputs":["status"]},
    {"id":"<complaints OID>","name":"complaints","revision":"1","action":"count","filters":["status"]},
    {"id":"<availability view OID>","name":"available_slots","revision":"1","action":"select","outputs":["code","starts_at"],"filters":["code"],"public":true},
    {"id":"<booking function OID>","name":"reserve_slot","revision":"1","action":"rpc","inputs":["slot_code","email"],"outputs":["reference"],"public":true}
  ]
}]
```

Only allow `public` for information safe for anonymous visitors or explicitly reviewed submissions and reservations. Every grant is a ceiling. Fixed filters chosen in AskBase narrow an operation. Enforce actual tenant boundaries through the database role, policies or pre-scoped views. Never treat an anonymous identifier or a claimed email address as proof of ownership. There is no general user identity mapping.

Review `askbase-v1/index.ts`, `catalog.mjs` and `gateway.mjs` together. The customer installation layout is `supabase/functions/askbase-v1/` containing all three files. The Deno entry point imports `npm:postgres@3.4.7`, uses TLS verification, one connection per request, transaction-local search path, lock timeout and statement timeout. Validate this driver, pooler, connection budget and certificate chain separately. The function needs the platform's canonical `SUPABASE_URL`. Audit access to ambient project secrets and exclude untrusted functions from that trust boundary.

The included `config.toml` fragment applies **only** to `askbase-v1`. Its custom bearer credential requires function-level authentication in place of the platform's user JWT verifier. Never change global verification or other functions. Review this decision and enforce request limits and abuse controls before the customer deploys the dedicated function. Verify missing, invalid and swapped credentials are refused before database work. The backend calls only `https://<ref>.supabase.co/functions/v1/askbase-v1`, with no redirects. Alternate domains, private hosts and direct database connections from AskBase are unsupported.

## 3. Evaluate from AskBase

1. After staging approval, use `ASKBASE_SUPABASE_TOOLS=1` in a disposable AskBase installation. Run the normal application migrations and restart its API and worker. Set `ASKBASE_PUBLIC_URL` to the exact HTTPS origin for browser confirmation. Same-origin loopback is available for local testing. Do not replace the installation encryption key.
2. In Settings → Integrations choose Connect Supabase. Enter the display name, project origin, integration identifier and dedicated secret. Confirm shared trust. Test connection checks the binding and authorized operation count. Test and save probes again. No tool is assigned automatically.
3. Choose Create tool. Search approved objects by operation. Pick a target, name the task, choose outputs, map each required field and review filters. For complaint intake, ask for a description, choose a fixed nonsecret category and return only the generated reference. For Count, set a required status filter. For Update require equality on the unique reference. For booking, pass slot code and contact to the RPC. Never put a credential or confidential value in a mapping, name or guidance.
4. Test reads with disposable samples. Write preview validates the mapping without calling the mutation or checking database constraints. Choose Save as disabled, then review and approve. After adding grants and an allowlist rule on the project, reopen or refresh the builder. Approve each additional tool separately.
5. Owners and admins manage tools. Members require specific opt-in. Updates are admin-only. Allow anonymous access only after reviewing the exact fields for named Web chats and widgets. Selected outputs can enter provider prompts, citations, retained transcripts and future chat context. Use only information safe for **everyone who can read that history**, even if execution is restricted to admins.
6. Draft switches affect Draft. Choose tools explicitly at publish. Saving from a version requires fresh selection of writes. Web chats and widgets can use only their served version and approved channel ID. API clients, Slack, Gmail and evaluations cannot use these tools. Read the affected versions and channel pins before suspension, edits or removal.
7. For a write, the user opens Review details on the original turn, supplies missing inputs, verifies the exact change and confirms or cancels. A typed yes cannot confirm. Editing replaces the approval. A reload loses browser proof. A confirmed result appears on the card without a second model call.

### Limits and recovery

- Shared cap of eight remote connections per organization, 20 tools per connection and 20 remote selections per version. Metadata pages contain up to 100 operations and 128 fields each. First-page cache lasts five minutes. A partial page cannot prove deletion. A failed refresh can show stale information. Refresh successfully before editing. Changed contracts must be selected and reviewed again, then republished. Added grants never expand a frozen projection.
- Use simple identifiers and scalar inputs. Maximum 12 model arguments, 20 projected fields and 20 rows, default five. Use an explicit offset for timestamps and a string for exact decimals. No model-supplied write booleans, JSON, arrays, null assignments, bulk writes, arbitrary SQL, schema edits or deletes. Approved functions need named scalar inputs, no overloads or default arguments and a table result. All RPCs require confirmation.
- Bump the operator revision whenever policy, view dependencies, function semantics or defaults change. Stop calls first during DDL or policy changes. Refresh and explicitly reapprove affected definitions. For upgrades stage a reviewed version of the whole bundle and verify compatible bindings before switching. Never silently replace business objects.
- For a compromised credential, suspend immediately, revoke the old binding in the project and provision a replacement. Replace the integration secret in AskBase on the same binding, refresh and review before resuming. Failed replacement preserves the saved encrypted value. Successful rotation invalidates existing proposals. Disconnect removes AskBase's connection. The project owner must separately remove the binding and revoke access.
- Review expires after five minutes. Worker maintenance clears expired parameters, marks interrupted sends unknown and purges action records a day after expiry. Check status uses only the receipt. After a crash, timeout, suspension or lost browser proof, verify the business record before starting a new action. Never replay an uncertain write. The owner can reconcile via `askbase_private.receipts` using the opaque request ID and binding. Restrict access to those records and the `askbase.supabase.audit` logger. Keep receipt records longer than local reconciliation, delayed requests and backup restoration windows. No automatic customer-side deletion runs. Establish a reviewed retention and purge process. Do not reuse request IDs.
- Roll back execution by disabling the flag and restarting the API and worker. Preserve credentials, encryption key, snapshots, receipts, database and backups. Schema downgrade refuses outstanding action records and Supabase definitions. Never restore an old application database over customer-side changes or assume a rollback will reverse them. Remove project objects only after auditing dependencies and preserving business data.
- Before rollout rehearse on staging with distinct tenants, access revocation, a pin change, one concurrent reservation, a lost response and a restored backup. Check receipt and row counts, logs, provider costs and policy isolation. If any check fails, leave execution disabled.

# AskBase engineering checklist

Use this checklist when planning, writing, reviewing and pushing every change.
Run commands from the repository root. Keep the checkboxes here blank. Record results
in the active plan and carry the final evidence into the change summary or pull request.

[Release workflow](#release-workflow) · [Planning](#planning) · [Before coding](#before-coding) · [Implementation](#during-implementation) · [Code review](#code-review) · [Testing](#testing) · [Phase completion](#phase-completion) · [Pre-commit](#pre-commit) · [Pre-push](#pre-push)

**Pass rule.** Review every design and maintainability item for each phase and again
for the complete outgoing change. For each applicable check, record **pass** with evidence
or **blocked** with the failure or missing verification. Explain **N/A** by scope.
A required check that was skipped, failed or lacks evidence blocks completion and push.

## Git worktrees

Do not create Git worktrees, by hand or through an agent or tool, including for tests,
comparisons or parallel work. Work in the main checkout and switch branches there. Commit or
stash unfinished changes before switching.

## Release workflow

Development targets `dev`. Use a topic branch and a PR into `dev` for contributor work.
Never push directly to `main`, including for documentation and hotfixes. Every merge to
`main` is a release. Keep the release branch current with `main` before opening the next PR.
Use a merge commit for the long-lived `dev` branch. After a squash merge, synchronize
`main` back into `dev` before continuing. No automatic deletion of `dev`.

### One-time repository setup

1. A maintainer creates `dev` from the intended starting commit and enables GitHub Actions
   and publishing to the repository's GHCR package. The initial workflow must arrive via
   the same reviewed `dev` PR. Run it on `dev` first so GitHub can discover the check names.
2. Protect `main` in GitHub with a branch ruleset. Require a PR, both **Branch and version policy**
   and **Release gate** from GitHub Actions, and an up-to-date branch. Block force pushes,
   deletions and bypasses, including for administrators. Require reviewer approval when
   another maintainer is available. Have trusted maintainers review workflow, release
   script and installer changes. Rules on GitHub are necessary to prevent a direct push.
3. Restrict who can update release tags and write packages. Allow the publishing workflow
   to create new tags. Keep Actions permissions read-only by default. The publish job uses
   the automatic token with contents and packages write access. No personal token is needed.
4. After first publication, set the linked GHCR package to public and check an anonymous
   pull of the versioned image from a clean client. Public source alone does not set package
   visibility. Verify the tag, linked commit, release notes and image digest.

### Each release

- [ ] Follow the regular review and pre-push checks. Test changes on `dev`. Choose a stable
      `X.Y.Z` higher than both the current `main` version and all existing stable tags.
      Use a patch for fixes, minor for compatible functionality and major for breaking changes.
- [ ] On `dev`, set the root `VERSION` to that number without a prefix. Write
      `docs/releases/vX.Y.Z.md` with changes, compatibility, migration and recovery advice.
      Review the first proposed `0.1.0` baseline carefully. Earlier databases are outside
      its supported upgrade path. Never change an already released migration.
- [ ] Open a same-repository PR from `dev` to `main` titled exactly `Release vX.Y.Z`.
      For example, `Release v0.1.1` requires `VERSION` containing `0.1.1` and
      `docs/releases/v0.1.1.md`. Include checks, known limitations and rollback instructions.
      Wait for both required checks. Review the final merge result and obtain release approval.
- [ ] Merge with a merge commit or squash. The [workflow](../.github/workflows/release.yml)
      verifies GitHub's merged PR record and tests the main commit again. The serialized
      publish job smoke-tests the merged image, pushes the version to GHCR, creates the
      matching Git tag and GitHub Release with the digest, then advances `latest`.
      Wait for completion before merging another release. Verify the published artifacts.
- [ ] On failure, inspect Actions and the existing tag, package and release. Rerun the same
      failed run only while that commit is still the tip of `main`. The job can resume after
      an image or Git tag was created. A mismatched artifact, manually edited release, or
      superseded commit requires maintainer review. Never move a version tag to fix a release.
      Ship source corrections through `dev` with a higher version.

Run the offline workflow checks with `backend/.venv/bin/python -B -m unittest discover -s deploy`.
The image smoke helper is for disposable GitHub runners. The release job must never run
against customer infrastructure. Publishing does not update a customer's server.

## Planning

All implementation plans stay local to this checkout in `docs/plans/`. Git ignores the
directory, so create it when needed with `mkdir -p docs/plans`. Never force-add plans or
link to them from committed files. Keep shared requirements and decisions in [SPEC.md](SPEC.md).

1. **Find the work.** Look in `docs/plans/` by feature, issue and affected modules.
   Open the matching plan, read the last verification record and compare it with the
   current code and [specification](SPEC.md). Resume at the first unmet criterion.
   Reopen a completed criterion if a later change invalidates its evidence.
2. **Create or revise one plan per change.** For new work use `docs/plans/<short-name>.md`.
   Link the request or issue when available. Record the problem, current behavior,
   intended outcome, exclusions and constraints. Keep related phases in the same file.
   A small fix can use a single phase.
3. **Order the phases.** Split by independently testable outcomes. Identify dependencies,
   affected clients, data changes and recovery steps. Keep an API change and its consumers
   together so each completed phase leaves the application usable.
4. **Define success before coding.** Copy the template below for each phase. Give each
   criterion an observable result and a way to prove it. Set request, query or latency
   limits from the expected workload and baseline when performance matters.

```md
## Phase <number> — <observable outcome>

- Starting state and dependencies
- Affected paths, proposed approach and risks
- Implementation steps in dependency order
- Recovery if the change fails partway through

### Success criteria

- [ ] Given <state>, when <action>, then <visible result and persisted state>.
- [ ] Given <error, competing action or denied access>, then <safe outcome>.
- [ ] <Measured limit or invariant> holds for <representative workload>.

### Verification

| Criterion or review item | Test, command or observation | Expected and actual result | Status |
| --- | --- | --- | --- |
| <item> | <reproducible check> | <comparison> | <pass, blocked or N/A with reason> |

Record the revision or working diff, test environment and remaining blockers.
```

For example, a website preview phase can require zero content requests on initial list
load, one on first open and no additional fetch when switching the same preview to full
page. A delayed response for page A must never replace page B after the user switches.

## Before coding

- [ ] Read the relevant [product requirements](SPEC.md) and [project rules](../AGENTS.md).
      State the expected behavior, who may use it and what must remain unchanged.
- [ ] Run `git status --short --branch`. Identify existing edits and keep unrelated work separate.
- [ ] Trace the affected path from the caller to storage or the external service. Find the
      existing implementation and tests before adding a new abstraction.
- [ ] Pick a concrete way to prove the change works. For a bug, reproduce it and write a
      regression test that fails for the original reason.
- [ ] Identify competing callers, data ownership and failure points. Capture baseline counts
      or timings before changing a slow path. Choose the applicable [tests](#checks-by-change-type).

## During implementation

- [ ] Work on the first open phase. Implement one behavior at a time, from a failing
      test through the smallest complete change to a passing test. Refactor with tests green.
- [ ] Review the affected paths against the checklist below as you edit. Run focused
      tests after each change and record evidence against its success criterion.
- [ ] If the design changes, update the plan and recheck affected assumptions, callers
      and earlier criteria. Document why the approach changed. Keep unrelated work separate.

## Code review

### Design and maintainability

- [ ] **Single responsibility.** Each function, component and service has a clear purpose.
      Separate validation, business decisions, persistence and presentation.
- [ ] **DRY.** Give each business rule, default and limit one authoritative definition.
      Reuse existing helpers and UI controls. Keep independent rules separate even if they look similar.
      Keep authorization and validation on the server even when the UI offers early feedback.
- [ ] **One agent, built once.** Only [agent_service.py](../backend/app/services/agent_service.py) builds
      the agent graph, system prompt and turn budgets. Draft and version chat, both APIs, every
      channel and evaluations call it. A new entry point only loads history, chooses the target
      and saves the result. Pass differences in as arguments. `grep -rn "create_agent\|StateGraph" backend/app`
      must show that one file.
- [ ] **KISS and YAGNI.** Use the simplest design that satisfies the current requirements.
      Remove obsolete branches, dead code, speculative options and temporary workarounds.
- [ ] **Dependency injection.** Assemble shared API and worker dependencies in
      [composition.py](../backend/app/composition.py). Inject request-scoped controllers through
      [named providers](../backend/app/http_providers.py). Check that concurrent requests keep
      separate tenant context and that partial startup and shutdown failures release resources.
      Call the directly responsible service. Isolate provider-specific behavior in adapters.
- [ ] **Clear contracts.** Use descriptive names, explicit units and typed inputs and outputs.
      Use Python type hints and strict TypeScript. Validate unknown data at the boundary
      before using it. Avoid unchecked casts and `any`.
      Explain non-obvious constraints in comments. Keep the diff free of unrelated formatting.
- [ ] **Configuration.** Look for repeated limits, timeouts, magic values and environment-specific
      URLs. Put deployment settings in validated configuration. Name domain constants where the
      rule lives and derive UI choices and agent instructions from the effective settings.
- [ ] **Predictable failures.** Handle expected errors explicitly, return actionable messages
      and preserve diagnostic context safely. Distinguish empty results, denied access,
      cancellation and provider failure. Avoid silent fallbacks and blanket exception handlers.
- [ ] **Review the whole path.** Check every caller, background job and public surface that
      shares the changed behavior. Explain new dependencies, persistent state or abstractions.
      Remove superseded paths, unused flags and stale fixtures in the same change.

### AskBase boundaries

Apply the checks for the paths touched by the change.

- [ ] **API.** Routers define HTTP contracts and access requirements. Controllers coordinate
      requests, services enforce business rules and repositories own data access. Validate inputs
      and allowlist response fields with Pydantic. Keep the frontend Zod schemas in sync.
- [ ] **Tenant isolation.** Derive access from authenticated membership or the authorized public
      endpoint. Scope every tenant query, join, subquery, cache key and job to its organization.
      Recheck permissions when tools execute.
- [ ] **Storage.** Use `VectorRepository` for all Qdrant operations and `RetrievalService` for
      indexed searches. Write only to the draft. Preserve version numbers, immutable snapshots,
      channel pins and evaluation targets. Visitors query only the version their channel serves.
- [ ] **Chat and tools.** Keep one assistant per organization and one agent loop for chat and
      evaluation. Build the prompt and callable tools from the same permissions. Enforce budgets
      before parallel dispatch. Allow paid web calls only for authorized Draft tools, web capabilities frozen
      into the target version, explicit imports and connection tests. Cancellation must leave no partial turn.
- [ ] **Security.** Keep keys, tokens, private content and raw provider responses out of logs,
      public errors and activity events. Use the established credential storage and URL validation paths.
- [ ] **Frontend.** Under `frontend/src/`, keep API calls in `lib/api/`, feature behavior in
      `features/` and reusable controls in `ui/`. Follow the [design system](DESIGN-SYSTEM.md).
      Handle loading, empty, success, error and cancellation states where applicable.

### Model replies

The reply a person reads is the model's. Server code checks it. It does not write it.

- [ ] **No stand-ins.** Add no fixed or templated text in place of a model reply, and no
      intent label that picks one. This covers greetings, thanks, clarifications, "what can
      you do" and "not found". Search the diff for string literals that reach `answer`.
- [ ] **Allowed fixed text.** Only errors, safety notices (`CHANGE_UNCONFIRMED`) and
      `NO_ANSWER` for a reply that cannot be shown, and on phone calls the paused, trouble and
      waiting messages ([why](SPEC.md#vapi)). A new one needs its reason in
      [SPEC.md](SPEC.md) and in the change summary.
- [ ] **No silent overrides.** List every branch that drops, rewrites or reroutes a
      question or reply. Each needs a test and a stated reason. Prompt wording must not
      send a question about the organization ("what services do you give?") to small talk.

### Request volume and N+1 queries

An N+1 occurs when loading a list triggers another request or query for each item.
Measure browser requests and server queries separately. One HTTP response can hide
hundreds of database calls.

- [ ] **Browser.** Fetch summaries once at the page or shared resource level. Render rows
      from that data. Load expensive details on demand. If all rows need related data,
      use a bounded batch or include the fields in the list response. Moving per-row
      fetches into `Promise.all` still sends one request per row.
- [ ] **Backend.** Inspect service loops, lazy relationships and serialization. Fetch related
      records with scoped joins, grouped aggregates or batched IDs. Check for inflated counts
      from one-to-many joins. Look for per-item Qdrant calls and repeated provider lookups too.
- [ ] **Pagination.** Bound page size and payloads. Use deterministic sorting with a unique
      tie-breaker. Apply the same scope and filters to rows and totals. Calculate report totals
      across all matching records. Test an empty page, tied sort values and a failure on the
      first row beyond the page limit.
- [ ] **Prove the cost.** Compare one row with a full page under the same cache conditions.
      Count requests by route in the browser or a fetch spy and SQL statements in a repository
      test. Record both counts. Within one batch, adding rows should add no per-row calls.
      For chunked work, verify the count at the batch boundary. Inspect the query plan for
      expensive scans or sorts before adding indexes.

### Frontend state and API compatibility

- [ ] **Contract.** Compare FastAPI routes and Pydantic models with the TypeScript client
      and Zod schema. Check method, path, organization, permissions, field names, enums, units,
      time zones, pagination and status codes. Test omitted fields separately from explicit
      `null`, `false`, zero and empty lists, especially on partial updates.
- [ ] **Real responses.** Exercise a serialized API response through the client parser.
      Cover malformed data, validation details and a lost session. Use the shared
      [HTTP client](../frontend/src/lib/api/http.ts) and its no-content path for 204.
      Check that the UI can recover without losing unsaved edits.
- [ ] **Stale data.** Give each request a key that distinguishes its scope, resource,
      filters, sort and page, or reset the owning component when scope changes. Pass the
      [resource hook's](../frontend/src/lib/use-resource.ts) abort signal through to fetch.
      Discard late results even if cancellation is ignored. Never retain previous data across
      organizations or sign-out. Test a slow first response arriving after a fast second one.
- [ ] **Refresh and rendering.** Share one owner for each polling or subscription lifecycle.
      Prevent overlapping refreshes, stop polling at terminal states and clean up on unmount.
      Check that rerendering, reopening a drawer or changing tabs creates no duplicate reads
      or writes. Refresh affected lists and details after a mutation without resetting unrelated drafts.
- [ ] **Streaming.** Check the [server events](../backend/app/agent_events/wire.py) against the
      [browser decoder](../frontend/src/lib/api/agent-stream.ts). Test interrupted streams,
      cancellation, terminal errors and reload after success. Verify saved history and visible
      activity match the caller's permissions. Exercise the JSON response API separately.

### Concurrency and recovery

- [ ] **Competing writes.** Define which operation wins, waits or returns a conflict. Disable
      duplicate submits in the UI and enforce the invariant in storage with a constraint,
      conditional update or transaction. A separate existence check followed by an insert
      can race. Send the same mutation from two clients and verify the final stored state.
- [ ] **Locks.** Use the existing organization-scoped [locks](../backend/app/core/process_lock.py).
      Acquire publication → corpus → version, or ingestion mutation → corpus. Never
      upgrade a shared lock or wait for a lock inside a database transaction. Keep transactions
      short and external calls outside them. Release resources on errors and cancellation.
- [ ] **Workers.** Use `BackgroundJobs` for dispatch, atomic claims and recovery. Follow the
      [reliability rules](../AGENTS.md#reliability-rules). Cover duplicate delivery, interrupted work, stale
      completion after retry and failure between storage and queue submission. Verify that
      [worker recovery](../backend/app/workers/worker.py) cannot duplicate side effects or
      let a partial index become publishable. Check that a busy tenant leaves others free to run.
- [ ] **Capacity.** Bound concurrency, queues, payloads and provider timeouts. Keep blocking
      operations off the async event loop. Retry only transient, safe operations within a
      defined budget. Check overload behavior and avoid replaying paid calls after an ambiguous timeout.
- [ ] **Prove the race.** Use barriers, events or controlled promises to force the competing
      operations into the risky order. Avoid sleep-based tests. Assert the response from each
      caller, the final record or pin, side-effect count and successful subsequent access.

## Testing

- [ ] Add tests with the change. Assert observable results and persisted side effects.
      Include relevant boundary values, invalid input, denied access and recovery after failure.
- [ ] Use deterministic fixtures for external providers. Use disposable data and services for
      integration tests. Follow the [test setup](GUIDE.md#run-the-checks) before running pytest.
- [ ] Run the smallest relevant tests first. Substitute the files for the behavior under review.

```bash
backend/.venv/bin/python -m pytest -q backend/tests/test_versions.py
npm --prefix frontend run test -- src/lib/api/versions.test.ts
```

### Real questions

Required when prompts, the agent loop, reply handling, tools or a channel adapter change.
Scripted fixtures cannot show what a real model answers. Ask these in Draft chat of the
running, rebuilt app, with a real model, and record each question with the reply as written.
The calls cost money, so get the owner's agreement first. Without it the check stays open.

| Ask | Expect |
| --- | --- |
| "Hi" | A natural greeting. No search. |
| "what services are you giving me" | A knowledge search and a cited answer about the organization. |
| "What can you do?" | A plain description of what is enabled. No internal tool names. |
| A question the knowledge cannot answer | A natural statement that it was not found. No invented fact. |

Do not publish or delete a version for this check without permission. A version keeps its frozen settings, but code
changes apply to every version.

### Checks by change type

| When changing | Verify before pushing |
| --- | --- |
| Tenant data or permissions | Use two organizations with distinct data. Prove authorized access succeeds and foreign reads, writes and retries fail without side effects. |
| Schema or indexing | Test fresh creation and upgrade from a populated database. Verify preserved data, rebuild failure and retry. |
| Publishing or retrieval | Use real Qdrant. Check visitor reads during publication, interrupted copies, pins, retention and correct source attribution. |
| Chat, tools or evaluation | Verify tool choice, revocation, parallel limits, citations, cancellation and saved history. Check that evaluations use the tools of what they test, that nothing leaves the server and no key is decrypted in Practice, and that public chat obeys the served version’s tool selection and budgets. Verify report totals across page boundaries. |
| Jobs or locking | Set `TEST_WORKER_REDIS_URL` to a separate disposable broker. Exercise concurrent organizations, same-organization serialization, duplicate delivery, shutdown and restart with a real worker. |
| UI or browser flows | Complete the changed journey in a browser at desktop and narrow widths. Check keyboard access, focus, errors, retry, reload and browser console output. |
| Installer or deployment | Run shell syntax checks and `docker compose config -q`. Exercise setup and restart in an isolated checkout with its own Compose project, ports, data and volumes. Preserve existing installations and backups. |
| Documentation only | Check local links, anchors, examples and command names against the repository. Run the relevant checks for any executable examples that changed. |

## Phase completion

- [ ] Compare the actual diff with the phase scope. Verify every success criterion,
      including failure handling, with the planned test or observation. Recheck earlier
      phases affected by the change. Record expected and actual results side by side.
- [ ] Review [design and maintainability](#design-and-maintainability) in full, then review
      [application boundaries](#askbase-boundaries), [request volume](#request-volume-and-n1-queries),
      [client compatibility](#frontend-state-and-api-compatibility) and
      [concurrency](#concurrency-and-recovery). Record evidence or a scope reason for each.
- [ ] Resolve every blocker and rerun the affected checks. Mark the phase complete only
      when all criteria pass. Start the next phase from this verified state.
- [ ] After the final phase, verify the integrated change across all phases. Transfer
      lasting decisions to the appropriate docs and regression tests. Preserve the verification
      summary, delete the completed local plan and keep unfinished plans in place.

## Pre-commit

These checks are manual. Review exactly what will enter the commit, including new files.

- [ ] Match the staged work to the active plan or final verification summary. Keep unfinished
      criteria open. Run the focused tests. For frontend changes, run typecheck and lint as well.
- [ ] Update [SPEC.md](SPEC.md) for product behavior, [AGENTS.md](../AGENTS.md) for project
      rules and [GUIDE.md](GUIDE.md) or public guides for instructions. Update the root
      [README](../README.md) only when the introduction or feature summary changes.
- [ ] Stage only the intended files or hunks. Exclude secrets, local configuration, data,
      backups, debug output and generated artifacts. Inspect tracked and untracked files.
- [ ] Confirm `git ls-files -- docs/plans/` prints nothing. A tracked plan remains tracked
      even when its directory is ignored.
- [ ] Check the staged diff for accidental deletions, unrelated edits and whitespace errors.
      If unstaged changes overlap, verify the staged snapshot independently.

```bash
git status --short --branch
git diff --check
git diff --cached --check
git diff --cached
```

- [ ] Keep each commit focused and explain the change and its purpose. Coding agents commit
      only when explicitly asked.

## Pre-push

- [ ] Confirm the target branch and review every outgoing commit. Check the complete diff
      against the intended base, including migrations, dependencies and lockfiles.
- [ ] Repeat the [code review](#code-review) on the combined diff, including interactions
      between phases. Check every outgoing phase against its [completion criteria](#phase-completion).
      Recheck request counts, races and API contracts where changes interact.
- [ ] For code changes, run the full checks below against the revision being pushed.
      For documentation-only changes, use the documentation checks above and review the diff.
- [ ] Run the applicable checks by change type. Record the revision, commands, results,
      manual observations and any skipped tests with reasons. Distinguish simulated provider
      results from live checks. Paid checks require explicit opt-in and dedicated credentials.

```bash
backend/.venv/bin/python -m pytest backend/tests
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend run test
npm --prefix frontend run build
```

- [ ] Resolve failures and investigate new warnings. Rerun affected checks after edits.
      A skipped required check stays open. Never weaken an assertion or disable a check to pass.
- [ ] Confirm the final commit matches the tested revision and no unintended files are
      included. Coding agents push only when explicitly asked.

Include the tested commit, phase outcomes, design review, applicable checks, measured
results and reasons for exclusions in the push or pull request summary. If the commit
changes, reassess the diff and refresh the evidence before pushing.

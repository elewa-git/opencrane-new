# Get the domain clean-up green, reviewed and merged

You are working on `elewa-git/opencrane-new`, branch `refactor/domain-cleanup`, under #1031.
This is an outside review of commit `c4f1819c2` (25 December 2026) against `main` at `d26d2f6dd`.
You already folded the previous review into `docs/architecture/migration-plan.md`. This one checks
what was built since.

Treat every finding as a claim to check. Rerun the command before you act on it, and say so
plainly if one is wrong. If the branch has moved past `c4f1819c2`, recheck on the new tip first.

## The main point

The structure is much better. The way it is being delivered is now the biggest risk.

The branch holds 3,139 commits made in three days. When I checked, it had no pull request and no
CI run of its own, and `main` had received none of it. The only CI run that includes this work
belongs to #1334, a dependency fix that targets the branch. Five local checks fail on the tip.

**Stop moving code. Make the tip green, then land it on `main` in parts.** Do not start another
move, split or rename until the first part has merged.

## What is confirmed good

Do not redo or re-review these.

| Earlier finding | State at `c4f1819c2` |
| --- | --- |
| Seven Server imports from Ops, five product imports from scripts | Gone. The list of known violations is empty and `lint:deps` passes. |
| 14 pairs of libraries that needed each other | Resolved by the enforced library order in `.dependency-cruiser.cjs`. |
| Whole-stream read guard missed new apps and renamed readers | Fixed. The total is unchanged at 297 (292 known, 5 rebuild). |
| HTTP requests in Web components | None left, by the repository's own check. |
| Event catalogue | 180 event types still agree with the registry. |

`main` has no commits that the branch lacks, so there is nothing to merge back yet.

I also ran the three moved grant helpers in `libs/authz/main/src/checks/decision-grants.ts`
(`authorityTeams`, `grantReceiptGrantees`, `matchesGrantKind`) beside the originals on 200,000
random histories. There were no differences. This covers those three functions only.

## What is wrong

### 1. Five checks fail on the tip

| Command | Result |
| --- | --- |
| `node scripts/check-whole-stream-reads.mjs` | FAIL. Six files are reported as new entries. |
| `node scripts/check-event-writers.mjs` | FAIL. `chat/commands/close-cleanup.ts#appendTerminal` writes `agent.turn_completed` and `agent.turn_failed` with no recorded exception. |
| `npm run typecheck` | FAIL. `apps/server/test/bridge-channel.test.ts:439` and `:441`. |
| `npm run lint:code` | FAIL. Five `no-base-to-string` errors in three `apps/computer/test` files. |
| `npm run lint:typescript` and `npm run lint:jsdoc` | FAIL. Style findings, and 59 missing descriptions. Mostly `apps/server/src/chat` and `apps/ops/src/routines`. |

These passed: `lint:deps`, `lint:architecture`, `lint:debt`, `lint:workspaces`, `lint:readmes`,
`check:events`, `check:package-licences`, the package and dev-stack typechecks, and the Web tests
(2,345 tests in 184 files).

NOT RUN by me: the root test suite, the live journeys and a fresh installation.

The six files in the read guard are under `apps/server/src/chat/`: `approvals/approvals.ts`,
`approvals/bridge-approvals.ts`, `budgets/budget-stops.ts`, `children/child-routes.ts`,
`commands/close-cleanup.ts` and `live/private-output.ts`.

Both guards pass at `55f6073b9` (25 December, 01:25 UTC). The read guard already fails at
`893077921` (01:53 UTC). Look at the chat regrouping commits after `55f6073b9`.

### 2. The guards are growing because nothing lands

The plan says that a change which hides a move must wait until the move is in the base revision.
The base has stayed at `d26d2f6dd`, so that moment never comes. The checker has instead gained
code that recognises individual moves by file path, and even by exact import text. See
`scripts/whole-stream-moves.mjs`, `whole-stream-history.mjs`, `whole-stream-contracts.mjs`,
`permission-moves.mjs`, `catalogue-grant-move.mjs` and `gateway-acknowledgement-move.mjs`.

The read and move scripts, with their tests, have grown by about 4,300 lines. Their exceptions are
written by the same work they are meant to check. Merging removes the need for them.

### 3. There is no review record

The owner approved moving access-check files **with no change in behaviour**, and asked for each
such move to be reviewed on its own. I found no pull request where that happened. Some of these
files were also rewritten after they moved. For example, `6dd76b0c7` moves the grant helpers and
`5ea3fa709` rewrites them. Separate commits are what the plan asks for. The separate review is missing.

### 4. Models is still the largest library

`libs/models` went from 192 source files to 136, and `libs/models/main` still has 126 of them, about
19,900 lines. It still holds approvals, account selection, OAuth, credential release and Memory
preparation, which `areas.md` assigns to Tools, Secrets and Memory. The plan gives reasons for some
of these. Do not split it further now. List what remains, with its owner and the import that blocks it.

### 5. The five services exist as folders, not as deployments

`infra/package/chart/templates/apps.yaml` deploys `openfga`, `server` and `web`. Admin API,
Agent Gateway, Approver and Budget have source folders but no Deployment. Each permit still lives in
the memory of one process (`libs/models/main/src/mcp-dispatch.ts:121`), so Approver cannot yet have
two replicas. Your plan already says this. Keep it as separate work after the clean-up has landed, and
do not report the service split as done.

### 6. Smaller points

- 28 `routine-*.ts` files still sit directly in `apps/server/src`. Routines is parked, so leave them
  and record them as remaining.
- The rule for old revocations with no recipient kind is repeated in about a dozen source files.
  `granteeKind` is still optional in `libs/events/grants/src/grants.ts:22`. Record this as a follow-up.
  Do not change it here, and do not assume old records are absent.
- `libs/` went from 9 packages to 134. Check that each small package has a real caller outside its
  own domain. List candidates to join together, but do not join them now.

## What to do

**Step 1. Freeze and repair.** Fix the failing checks in finding 1 and nothing else. Fix the cause.
Do not add a path to a move script, raise a baseline, add a suppression or loosen a rule to get a
pass. If a moved read cannot be traced, restore the original code in that file, or undo that move and
save it for after the merge. Then run `nice -n 10 npm run quality` and report every result.

**Step 2. Get real CI.** Push, then open one draft pull request from the branch to `main`, marked as
not for merging. Its purpose is to run full CI on all the work. Fix what CI finds.

**Step 3. Propose how to land it.** The history is linear, so an earlier commit can be landed first
and the rest after it. Propose the cut points in a comment on #1031. For each part give:

- the last commit, and proof that the checks pass at that exact commit
- the domains it covers, in one sentence
- the access-check files it moves or rewrites, listed for separate review
- the member journeys to run on a fresh dev stack

Start with the smallest part that works alone: the guards, then Events and the platform libraries.
If the history has no green commit at a sensible boundary, say so and propose another way.

**Then stop and wait for the owner.** These parts will be far larger than the 800-line guide, and the
merge method matters because squashing would break the link to later parts. Both are the owner's choice.

**Step 4. After approval, land one part at a time.** A different model reviews each part. Run its
journeys on a fresh stack and merge before opening the next. Delete the move-specific exceptions as
soon as `main` contains the move they describe.

## Limits

- No new features, moves, renames or packages.
- Never raise the whole-stream read total. Never skip or weaken a test.
- Do not rewrite the branch's history or force-push.
- Keep npm workspaces and dependency-cruiser. Do not add Nx or another build tool.
- The pilot stays paused, Routines stays parked and search by meaning stays off.
- Tickets listed in #1333 wait for the owner.
- The clean-up is not done until a fresh installation passes its journeys.

## What to send back

1. A table of the findings above: confirmed, partly right or wrong, with the command you ran.
2. Every check with PASS, FAIL or NOT RUN, and the commit it ran on.
3. The proposed parts from step 3.
4. The questions only the owner can answer, each with your recommendation.

Keep it under two pages. Do not give a percentage for the migration.

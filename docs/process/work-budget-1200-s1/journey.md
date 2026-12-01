# Member monthly budget

Journey on a fresh dev stack: PASS.

On 1 December 2026, a fresh secondary source stack passed the complete budget
journey at 1280 px and 390 px. Slot 1 was claimed after five continuous minutes
with its slot free and host load below 6. Earlier checks waited for another task
and for load spikes to settle. The live pilot was excluded from that wait and
left alone. Fresh startup and the standard browser and replay journey also passed.

The primary member signed in through Zitadel and sent four real browser turns to
the free stand-in: one turn on each model at each width. Existing development
sessions and saved member events supplied the owner and two comparison members.
The owner used the existing budget and model-choice APIs to prepare the checks.
The member read the actual Account page throughout.

## Browser steps

| Step | 1280 px | 390 px |
| --- | --- | --- |
| Member without an assigned limit sees “No limit set” and asks an owner | [PASS](no-limit-1280.png) | [PASS](no-limit-390.png) |
| Member runs turns on two models and sees limit, used, left, model split and reset | [PASS](member-budget-1280.png) | [PASS](member-budget-390.png) |
| Second member sees only their own zero use and no model rows | [PASS](other-member-1280.png) | [PASS](other-member-390.png) |
| Owner removes the second member through People; Account clears their amounts | [PASS](access-refused-1280.png) | [PASS](access-refused-390.png) |

The assigned monthly limit was 5,000 cents. At desktop width, Account showed
40 cents used and 4,960 cents left: 39 cents for `gpt-6.1-sol` and one cent for
`gpt-6-luna`. After two more phone-width turns, it showed 42 cents used and
4,958 cents left: 40 cents for `gpt-6.1-sol` and two cents for `gpt-6-luna`.
Every displayed amount matched that member’s saved records. Two earlier pending
records from the standard journey’s Stop checks stayed in the approximate total.
The four new turns settled normally. Actual provider spend was zero cents.

Account updated after every turn. Its page recorded no navigation or reload.
The second member saw zero use while the first member’s use was non-zero. After
removal, their card showed “Your budget is no longer available” and contained no
amounts or model rows. Each screenshot check found no horizontal overflow. The
reset date was 1 January 2027 at 00:00 UTC. [The small result file](result.json)
records the checks and amounts.

All eight feature screenshots were copied before teardown and inspected at both
widths. The private copy also retained the baseline screenshots and 28 redacted service
logs. Raw records stay outside the repository as `startup.log`, `journey-run.log`
and files in `service-logs`. The repository contains only this receipt, the small
result file and the eight screenshots.

Teardown: PASS. `down.sh --id 1` completed. A later status check reported `free`,
and checks found no slot 1 containers or namespaces. The worktree remains for review.

Product source: `5609b98cdedfdacc485c74f2685c691c19f2533e`.

## Source checks

| Check | Result |
| --- | --- |
| Backend, live socket and protocol tests, twice | PASS — 27 tests in four files each run |
| Full web suite | PASS — 1,713 tests in 96 files |
| Changed web tests, focused repeat | PASS — seven tests in two files |
| Production web build | PASS |
| Full typecheck, including package and dev-stack code | PASS |
| Event catalogue | PASS — 177 event types |
| New API field names | PASS — seven names pass the existing risky-field rule |
| Knip | PASS — two existing configuration hints |
| ESLint on changed code | PASS — no warnings |
| Changelog and Markdown | PASS |
| README, whole-stream-read and lint-debt checks | PASS |

All tests, lint, typecheck and builds ran under `nice -n 10`. No full root test
suite ran. The production build retained the existing Mermaid, CSS-size and
noVNC warnings.

## Test strength

The first test commit, `47865e90c`, failed because the monthly member summary did not exist.
The Account tests failed before the card existed. A later test failed with null
instead of 5,000 cents when a personal assistant inherited the installation limit.
That case now passes, including a larger assistant limit that must still respect
the installation limit.

Removing the requester filter made the money test include another member’s
charges and fail. Removing pending charges made the approximate-total test fail.
Both rules were restored before the passing runs. The real socket tests use NATS,
PostgreSQL and OpenFGA. They check separate members, live charge changes, missing
limits and removal of access.

## Make it right

The card reuses the existing budget records, money formatter, accounting totals,
socket service and `chat-context` subscription. A shared strict schema reuses the
existing cents validator and keeps the server and browser on the same reply shape. A small frame builder separates
reading the budget from socket delivery and its access checks. No event, table,
dependency or spending rule was added.

Shipped code changed by 272 added plus deleted lines.

No independent review was run by this task. The orchestrator handles that review.

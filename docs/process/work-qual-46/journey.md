# Governed tool approval on a fresh package

**1 December 2026 · Journey PASS · Collector PARTIAL.** Read, Ask, Approve and
Deny worked at 1280 and 390 px on one fresh slot-1 packaged install. The fixture
received exactly two writes: one for each approved action. Neither denial sent a
write. No product wiring changed. Part of #46.

## Install and scope

Product source: `bfdf8dc11ae7f404ff8899253d5132ed874e23c2`. The journey ran before
this receipt commit. [Results](results.json) record the image digests, fresh storage
claim identities, publication acknowledgement, costs and teardown checks.

The branch's [application approval](https://github.com/elewa-git/opencrane-new/actions/runs/46764093564)
and [scanner approval](https://github.com/elewa-git/opencrane-new/actions/runs/46764100097)
passed and retained their artifacts before preparation. The application digest was
`sha256:5c76d046be1d14c093d25715db9cd25867d4e0477f8d5203f6605cdbb6c240d3`.

Slot 1 was claimed through `claim.sh --id 1` after a recorded 332-second window
with one-minute load below six. Only the live pilot was excluded from the wait.
Every stack and browser command used `DEV_STACK_ID=1`; stack commands supplied
`--id 1`. Package preparation, private preparation, installation and package check
passed. Retained test sign-in settings were checked in read-only mode. The install
used `OPENCRANE_ACCEPT_DEV_HOST_RISK=accepted-dev-box-366` for the reported F1/F2
swap and crash-dump conditions. No host settings were changed.

The free model stand-in drove the real native agent, proxy, policy decision,
approval hold and gateway dispatch. The existing Stage B TLS adapter was mounted
as a test fixture in the approved package, with one shared `apps/demo-mcp` process.
The image digests stayed unchanged. This qualifies the governed path with that
local transport; public hosting and a paid model are **NOT RUN**.

## Person's journey

Real SSO sign-in passed. The tool definitions were discovered, reviewed and
published through the signed-in browser session. The read tool was Allow; the
write tool was Ask; both declared zero cents. Person and assistant grants were
current, and the gateway acknowledged the exact publication.

| Action | 1280 px | 390 px |
| --- | --- | --- |
| Ask the assistant to read the quote | PASS: read dispatch and returned quote | PASS: read dispatch and returned quote |
| Ask for a write; leave consent pending | PASS: counter stayed 0 | PASS: counter stayed 1 |
| Click Approve | PASS: counter 0 → 1; one dispatch; same-turn answer | PASS: counter 1 → 2; one dispatch; same-turn answer |
| Ask for another write; click Deny | PASS: counter stayed 2; zero uses and dispatches; action ended | PASS: counter stayed 1; zero uses and dispatches; action ended |

Execution order was desktop read/approval, phone denial, phone read/approval, then
desktop denial. Denials used new chats with the same person and personal assistant.
The fixture was not reset between cases. Every accepted fixture
write increments its counter, including a request for the already selected slot.
Each denial ended with the stand-in's plain reply, “The demo tool did not return a
quote”, and the visible “Denied by you” record said nothing was sent.

[Desktop records](evidence-1280.json) and [phone records](evidence-390.json) retain
original request, decision, approval use, dispatch and turn-completion events with
fixture readbacks. The desktop approved write is shown by its saved dispatch and
readback evidence; the 390 px screenshot also shows the approved write. The existing
`checkStageBApproval` accepted the first approval.
The phone check verified the one-write increment, event order, permit/dispatch
links and the same turn. Both received request-body hashes and matching call ids
are in [results](results.json). Tool spending and paid-provider spending were
**0 cents**. The free stand-in recorded **12 synthetic model cents**, with 158
synthetic cents reserved across the four conversations.

All six selected screenshots were inspected. The phone waiting card needed a
1016 px capture height to show its complete details and both controls.

| View | 1280 px | 390 px |
| --- | --- | --- |
| Read and approved same-turn answer | Saved dispatch/readback evidence | [PASS](read-approved-390.png) |
| Pending Ask card before consent | [PASS](ask-1280.png) and [shown again](read-approved-1280.png) | [PASS](ask-390.png) |
| Denied action ended with a plain reply | [PASS](denied-1280.png) | [PASS](denied-390.png) |

## Collection limits and privacy

**Collector PARTIAL.** The original desktop read/approval collector exited 0.
One private denial-helper correction changed its mistaken conversation-stream
name. The phone approval collector later exited with signal 15 after its Approve
click; the cause was not established. The final desktop denial collector reached
turn completion, then its policy read failed with a socket reset. Existing events,
browser views and direct fixture reads established the completed outcomes without
resending either action. No product fix or retry of an uncertain write was made.

**Diagnostic privacy FAIL, contained.** The final request-error diagnostic included
a disposable session cookie, and a raw log line was surfaced during inspection.
Retained diagnostic copies were redacted. Package teardown removed the server,
its per-install cookie key and the private slot directory, invalidating that cookie.
No diagnostic containing it is committed.

An earlier preparation refusal occurred because only main-branch approvals existed.
The clean product commit was pushed and the two branch approval workflows were
run before a new preparation. Raw evidence remains outside the repository:
`package-prepare-failure.log`, `package-up.log`, `collect-stage-b.log`,
`phone-approved.log`, `deny-1280.log`, `demo-calls.jsonl`, `budget-records.json`
and sanitised per-Pod service logs. Startup and service logs were saved before
teardown. `package-down --id 1` and `down.sh --id 1` passed; slot 1 reports free,
and its namespace and private directory are absent. The pilot and owner stack
were untouched.

## Own checks

PASS: workspace/package/dev-stack typecheck, event catalogue, Knip, Markdown,
changelog and public-privacy checks. The staged receipt also passed the secret scan.
ESLint is **NOT RUN** because no code file changed. The full root suite and
independent review are **NOT RUN**. Long waits, expiry, reconnect, Pod loss, public
deployment and native shell/file consent remain **NOT RUN**.

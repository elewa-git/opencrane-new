# Server request and recovery tests

[OpenCrane](../../../README.md) › [Applications](../../README.md) › [Server](../README.md) › Server request and recovery tests

**Checking the server before a change is accepted**

Change server behaviour → **Run request and recovery tests** → Fix any failures

A reply can be lost or a permission removed while someone's request is still in progress.
These tests follow requests through the server and check access, responses and saved results
together. A failure could mean someone sees private information, loses a saved result or
gets the wrong answer after a retry.

## What it is responsible for

Check access, responses and saved results together. Some cases repeat a
request after a lost reply or remove a permission while a request is in
progress. Other cases exercise the server's connection to a computer.

## Main files

- [Test environment](harness/README.md) checks port allocation and app import boundaries.
- [Administration and change receipts](administration/README.md)
- [Budget checks](budgets/README.md)
- [Computer access](computers/README.md)
- [Connection tests](connections/README.md)
- [File requests](files/README.md)
- [Sign-in and session checks](identity/README.md)
- [Model configuration](models/README.md)
- [Server lifetime](process/README.md)
- [Recovery checks](recovery/README.md)
- [Routine requests](routines/README.md)
- [Tool requests](tools/README.md)

[Memory](memory/README.md) checks whether a caller may see the source of a saved fact.

[Conversations](conversations/README.md) follows requests across chats and checks who can read a reply.

[People](people/README.md) covers invitations and changes to organisation membership.

[Audit history](audit/README.md) checks what administrators can see about
requests, dispatch attempts and how uncertain costs were settled.

- [File inspection](inspection/README.md) checks worker deadlines and safe refusals.
- [Survey replies](survey/README.md) describe what the HTTP tests expect after saving or
  revising answers.

- [desktop-connection.test.ts](computers/desktop/desktop-connection.test.ts) checks Pod identity
  and stream setup with a local stand-in for `kubectl`.
- [`recall-references.test.ts`](memory/recall/recall-references.test.ts) compares Recall with saved history.
- [Add-on requests](tools/access/addon-requests.test.ts) check role and input refusals,
  reviewed tools, private replies and rebuilding the queue.
- [Integration refusals](tools/catalogue/integration-refusals.test.ts) check that failed lookups
  cannot supply their own reason or disclose details of a tool run.
- [File delivery](files/delivery/file-delivery.test.ts) checks the order of file blocks,
  receipts and cleanup after a timeout, disconnection or write failure.
- [auth-flow.test.ts](identity/auth-flow.test.ts) follows sign-in.
- [Permission calls](../../../libs/admin/requests/test/permission-calls.test.ts) check caller identity, operation selection and public errors.
- [Permission routes](tools/access/permission-routes.test.ts) check the session and request size
  limits for model access, tool access and network destinations in a separate Fastify instance.
- [account-http.test.ts](identity/account/account-http.test.ts) checks the current member’s Account read.
- [chat-http.test.ts](conversations/messages/chat-http.test.ts) checks conversation requests.
- [Saved messages](conversations/summary/chat-message-facts.test.ts) check the session default and malformed fields.
- [Computer messages](../../../libs/conversations/frames/test/computer-frame.test.ts) keep unexpected fields visible to strict checks.
- [Socket messages](conversations/realtime/socket-inbox.test.ts) check that the test listener keeps the
  validator's output and rejects invalid messages before adding them to the list.
- [Private replies](conversations/bridge/reports/private-output-cleanup.test.ts) check that a disconnect clears pending output.
- [personal-plan.test.ts](models/plans/personal-plan.test.ts) checks private plan status and usage.
- [personal-plan-turn.test.ts](models/plans/personal-plan-turn.test.ts) checks the first test reply, refusals,
  lost trials and follow-ups, disconnection before Send and a reply at the organisation limit.
  After a lost reply it checks who can see the failure and how a new send clears it.
  It checks separate model permissions and payers on a managed installation and a pause
  between turn admission and renewal. It checks that a renewed turn pass keeps the saved route.
- [personal-plan-memory-gateway.test.ts](models/plans/personal-plan-memory-gateway.test.ts) sends a private
  turn through AgentGateway. The simulated subscription asks for Recall and answers from the
  saved fact. The test checks refusal after revocation and the organisation's spending.
- [Bridge recovery](conversations/bridge/replay/README.md) checks what happens after reconnecting.
- [Report batches](conversations/bridge/reports/report-batch.test.ts) check which pieces of an assistant reply can be saved together.
- [Computer reports](../../../libs/conversations/reports/test/report-events.test.ts) check each message against its saved event definition.
- [Support](support/README.md) sets up identities, services and controlled failures.

## How it connects

Contributors run these tests when changing the server. Some cases use local stand-ins, so a
pass does not prove that a live installation works.

The [server implementation](../src/README.md) owns the request and its
access checks. The bridge tests use [Computers](../../../libs/computers/lifecycle/README.md)
to pause and resume a computer. They use [Isolation](../../../libs/isolation/README.md)
for the same Kubernetes client as the running bridge.
[Website tests](../../web/test/README.md) check how a person
sees the result. See the [server guide](../README.md) for the test services.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/identity/auth-flow.test.ts
```

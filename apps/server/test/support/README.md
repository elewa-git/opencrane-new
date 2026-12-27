# Server test fixtures

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Server](../../README.md) › [Server request and recovery tests](../README.md) › Server test fixtures

**Testing the Server**

Set up an organisation and caller → **Control replies and failures** → Check what the caller receives

Many Server tests begin with the same things, including an organisation, a signed-in person
and the outside services a request needs. These helpers provide them and can delay a reply
or make a service fail at a chosen moment. If a helper is wrong, several tests may fail
together or miss a real fault.

## What it is responsible for

Create accounts, issue test requests and control the timing of replies or
service failures. Use a fixture when several scenarios need the same starting
conditions, keeping each expected result with its scenario.

## Main files

- [Personal plans](models/README.md) send messages as two members and record the Computer’s
  replies and failures. Each test can check the trial, follow-up and organisation charges.
- [Budget editing](budgets/README.md) checks charges for private calls and lets an admin
  correct a rejected payment group without losing the draft limit.
- [Connections](connections/README.md) test private keys and OAuth against local providers.
- [Conversations](conversations/README.md) prepare sessions and control the assistant bridge.
- [Desktop and takeover](desktop/README.md) control when a caller may watch or take over a Computer.
- [Recovery storage](recovery/README.md) prepares object stores and simulates outages.
- [Requests](requests/README.md) supply example bodies and check HTTP replies.
- [Tool requests](tools/README.md) include [add-on requests](tools/addon-requests.ts)
  that exercise sign-in and rebuild the queue.
- [Memory](memory/README.md) supplies the tool catalogue for gateway checks.
  [Personal plan grants](memory/private/private-plan-memory.ts) let the Computer receive
  a saved fact before its first turn. A [test provider](memory/private/private-recall-provider.ts)
  asks for Recall, then answers with the returned fact.
  [Exact search](memory/delivery/recall-backend.ts) uses the real Memory handler to
  check the caller and recorded conversation.
- [Approvals](approvals/README.md) start a conversation and a test tool behind the agent
  gateway. The [browser check](approvals/approval-browser.ts) uses the built Web app to
  check sign-in, a lost decision reply and the limit of one call per approval.
- [Routine delivery](routines/README.md) identifies the scheduled run and its private thread.
  [Saved events](routines/history/README.md) include a spending stop.
  [Spending checks](routines/delivery/routine-spending.ts) set a limit during a routine or
  reach it with reported usage.
- [People](people/README.md) prepares the first owner, admission receipts and reviewed removals.
- [Onboarding](onboarding/README.md) signs in a test member or saves their welcome.
- [Uploads](uploads/README.md) starts private object storage and checks files with ClamAV.
- [Auth fixtures](../../../../tests/fixtures/auth/test/fixtures.ts) supply sign-in settings and cookies.
- The [local provider](../../../../tests/fixtures/auth/README.md) handles sign-in and logout.
- [Bridge replacement](bridge-pod.ts) runs the real bridge against a counting driver.
  It uses the [pinned Computer image](../../../../tests/fixtures/computer/pod-template.ts)
  in the development registry and copies the current source tree into that image.
- [bridge-process.ts](conversations/bridge-process.ts) controls the assistant connection in tests.
- [Bridge replay](bridge/README.md) checks which text, model and thread reached the
  computer after a reconnect. It also describes the reports that the tests resend.
- [Shared assistant messages](shared-assistant-messages.ts) keep the full reply
  available to tests that look for private details in another member's chat.
  They also identify the start of a turn so tests can check when Server read its history.
- [Viewing fixtures](viewing/README.md) check who can watch a Computer, when its picture
  must stop and what the desktop actually sends.
- [WebSocket helpers](sockets/README.md) validate each received message, close code and reason.
- [Process tests](process/README.md) start Server, read its output and inject shutdown faults.
  Pass a validator to `parseJsonLines` to collect only the checked fields needed by a test.
- [memory-dispatch-changes.ts](memory/dispatch/memory-dispatch-changes.ts) saves Memory changes during
  dispatch and checks the scope history read positions.
- [stalled-storage.ts](recovery/stalled-storage.ts) delays a storage operation.

## How it connects

Server tests call these helpers for their starting conditions and keep the expected result
beside each scenario.

The [server tests](../README.md) decide what the caller should receive.
The real [sign-in handlers](../../src/auth/README.md) own the authentication
rules that the fixtures exercise.

## How to run or test it

To include Kubernetes replacement in the bridge check, use a prepared k3d
development stack with the pinned Computer digest available on port 5001.
Run `BRIDGE_SUSPEND_K3D=1 nice -n 10 npm test -- apps/server/test/conversations/bridge/bridge-suspend.test.ts`.

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/models/plans/personal-plan.test.ts
```

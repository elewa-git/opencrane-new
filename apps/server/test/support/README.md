# Server test fixtures

These helpers give server tests a known organisation, a caller and the
outside services needed to exercise a request.

## What it is responsible for

Create accounts, issue test requests and control the timing of replies or
service failures. Use a fixture when several scenarios need the same starting
conditions, keeping each expected result with its scenario.

## Main files

- [Connection fixtures](connections/README.md)
- [Conversation fixtures](conversations/README.md)
- [Desktop and takeover fixtures](desktop/README.md)
- [Recovery storage fixtures](recovery/README.md)
- [Request and response fixtures](requests/README.md)
- [Tool request fixtures](tools/README.md)

- [Memory tools](memory/README.md) supply the reviewed catalogue for gateway checks.

- [Approval fixtures](approvals/README.md) start a conversation and a test
  tool behind the agent gateway. The [browser check](approvals/approval-browser.ts)
  uses the built Web app to check the controls, sign-in, a lost decision
  reply and the limit of one call per approval.

- [private-plan-chats.ts](private-plan-chats.ts) reads setup and posts messages as two members,
  runs turn admission and records replies and failures from each simulated computer.
  It follows the generated gateway routes for the trial, follow-ups and the company spending check.
- [private-plan-memory.ts](memory/private/private-plan-memory.ts) prepares a saved fact and grants for a
  personal plan, then obtains the computer's turn pass through initial Memory delivery.
- [recall-backend.ts](memory/delivery/recall-backend.ts) connects a Computer to the real Memory handler.
  It checks the caller and recorded conversation after a successful delivery. It leaves
  signature verification with the handler and uses exact search.
- [private-recall-provider.ts](memory/private/private-recall-provider.ts) simulates a subscription asking
  the computer for Recall and answering with the returned fact.
- [Routine sender](routines/README.md) identifies the scheduled run and the private thread
  that may execute it.
- [routine-event.ts](routine-event.ts) builds test events, including a spending stop for a routine.
- [routine-spending.ts](routines/delivery/routine-spending.ts) sets a limit during a routine or reaches it with reported usage.
- [spending-journey.ts](spending-journey.ts) checks charges for private calls and lets an admin correct a rejected payment group without losing the draft limit.
- [People](people/README.md) prepares the first owner, admission receipts and reviewed removals.
- [Onboarding](onboarding/README.md) signs in a test member or saves their welcome.
- [Uploads](uploads/README.md) starts private object storage and checks files with ClamAV.
- [Add-on requests](tools/addon-requests.ts) send signed-in requests and rebuild the queue.
- [Auth fixtures](../../../../libs/auth/main/test/fixtures.ts) supply sign-in settings and cookies.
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

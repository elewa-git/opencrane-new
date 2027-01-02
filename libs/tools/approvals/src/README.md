# Approval requests and waiting calls

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool approvals](../README.md) › Approval requests and waiting calls

**Approving a tool action in chat**

Server checks chat access → **Find requests and check waiting calls** → Show status in the chat

After approving a tool call, a member needs to know whether it ran. This code finds the
requests in their visible chat history and compares the last attempt with the saved decision
and the computer that made the call. It can then report whether a retry is still possible.

## What it is responsible for

Find requests in the member’s visible history. Check whether the last attempt
reached the service and whether the same call can still be retried.

## Main files

- [requests.types.ts](requests.types.ts) describes read settings, saved positions and the live computer reply.
- [requests.ts](requests.ts) checks the audit index against saved events, includes
  newer requests and asks about waiting calls through the
  [callback](requests.types.ts) that Server supplies.
- [waiting.ts](waiting.ts) matches a waiting call and checks the proof for a retry.
- [original-call-status.ts](original-call-status.ts) matches the decision,
  recorded outcome and computer before reporting that a retry is possible.
  Both readers use `provedUnsent` to recognise a refusal before the tool ran.

## How it connects

Server checks access before showing the result, and Models reads the approval and decides
any request to try again.

[Server](../../../../apps/server/src/chat/approvals/approvals.ts) checks access before
showing a saved result. [Models](../../approval-decisions/src/approvals.ts)
reads the approval and decides any request to try again.

### Business logic

- Listings check the audit index against saved events and include newer requests.
- A possible retry needs proof that the tool was refused before it ran, plus a matching call
  that is still waiting.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/tools-approvals` from the
repository root. See the [tests](../README.robot.md#tests) for failure cases.

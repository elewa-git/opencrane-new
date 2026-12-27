# Model test helpers

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Models and spending](../../../README.md) › [Models](../../README.md) › [Model and tool access tests](../README.md) › Model test helpers

**Checking an assistant's model access**

Choose a scenario → **Prepare accounts and access** → Test the decision

Before a test can ask whether a model call is allowed, it needs an account, a requester and a
budget. The two helpers in this folder build that starting point for private and shared chats,
including account linking and members sharing one budget. A fault here can make a test fail
during setup or examine the wrong situation, so each expected outcome stays in the test itself.

## What it is responsible for

Build repeatable chat scenarios with members, teams, linked accounts and saved events. Keep each
expected outcome in the test that describes the behaviour.

## Main files

The only helpers in this folder are `private-chat.ts` and `model-admission.ts`. The other entries
are related helpers and tests kept elsewhere. See the
[shared test fixtures](../../../../../tests/fixtures/README.md) and
[model integration tests](../../../../../tests/integration/models/README.md) for the wider sets.

- [Connection publication](../../../../../tests/fixtures/models-accounts/test/connection-publication.ts) publishes the reviewed MCP endpoint and
  records its replacement when the previous address changes.
- [Connection release](../../../../../tests/fixtures/models-accounts/test/connection-release.ts) creates the assistant, calculates
  expected receipt digests and revokes the selected user's grant. Tests cover
  both current events and older revocations without a grantee kind.

- [Consent checks](../../../../../tests/fixtures/models-accounts/test/consent-waits.ts) pair a paused request with the access change it must detect.

- [Gateway usage](../../../../../tests/integration/models/gateway/test/README.md) checks settlement, rejected calls and audit replay.
- [Gateway process](../../../../../tests/fixtures/models-gateway/test/test-gateway.ts) starts a disposable gateway for the tests.
  Models checks the binary and routes. The helper waits for the child to confirm
  it opened its own port, even when another process answers the readiness checks.
  The fixture owner must stop the child.
- [Spending changes](../../../../../tests/fixtures/models-requests/test/spending.ts) supply an isolated test writer. The
  [Budget tests](../../../../../apps/budget/test/README.md) exercise the
  same command with a database session and competing processes.
- [Decision requests](../../../../../tests/fixtures/models-requests/test/test-decision.ts) open separate decision, command, settlement and tool
  listeners. The tool listener receives the same
  [spending check](../../src/mcp-dispatch.ts) as the private launcher.
  Use `restartPorts` to keep the decision and settlement addresses on restart.
  The test supplies the budget actor and must close the listeners afterwards. Closing waits for
  pending commands and reports handler failures to the test. The [in-memory helper](../../../../../tests/fixtures/models-requests/test/model-request.ts)
  awaits the same commands directly. [Failure and shutdown tests](../../../../../tests/integration/models/decision-commands/test/decision-internal.test.ts)
  check both paths.

- [`mcp-dispatch-fixture.ts`](../../../../../tests/fixtures/models-mcp/test/mcp-dispatch-fixture.ts) prepares a dispatch using a sample Codex request.
- [chatgpt-grant.ts](../../../../../tests/fixtures/models-chatgpt/test/chatgpt-grant.ts) checks the consent id in an encrypted test grant and
  recreates the older file format without that id.
- [chatgpt-issuer.ts](../../../../../tests/fixtures/models-chatgpt/test/chatgpt-issuer.ts) signs test identities and simulates renewal.
- [private-chat.ts](private-chat.ts) gives the server tests two ready computers, one linked
  account and a shared budget. It replaces the HTTP socket so one decision service handles
  signed linking and disconnection, plan choices and both members' model requests in memory.
  It follows the proxy request through the generated gateway routes without a listener.
  A managed chat can use a different company model and pause after a turn starts.
- [`model-admission.ts`](model-admission.ts) supplies private and shared chats, a simulated
  permission service and a log the budget actor can reload. Tests can request a fresh decision
  without plan confirmation for the same turn or a new one. Two members can use separate
  assistants with the same budget actor. It can record Stop or revoke model access during a write.
  It can wait for a member to reconnect after recording permission to send and before
  returning that permission. For managed calls it records the default provider, budget and turn binding.
- [model-request.ts](../../../../../tests/fixtures/models-requests/test/model-request.ts) signs passes for the saved computer and turn and calls
  the decision handler without a listener. It can replay the budget log and check the same
  passes again after a restart. It sends only the body to the development model and collects
  the reply events in memory. Managed tests keep the organisation's test key
  in a separate temporary directory from the member's ChatGPT grant.
- [`personal-requester.ts`](../../../../../tests/integration/models/personal-mcp/test/personal-requester.ts) sets up a caller for a personal tool.
- [`catalogue-evidence.ts`](../../../../../tests/fixtures/models-runtime/test/support/catalogue-evidence.ts) prepares evidence used in catalogue checks.
- [`dispatch-receipts.ts`](../../../../../tests/integration/models/personal-mcp/test/dispatch-receipts.ts) prepares records of tool dispatch.

## How it connects

The [ChatGPT renewal](../chatgpt-renewal.test.ts) and [decision payer](../decision-payer.test.ts)
tests use `model-admission.ts` to set up a case, then check the real permission code against it.

The [dispatch tests](../mcp-dispatch.test.ts) use the related dispatch helper and the [request
examples](../../../../../tests/fixtures/models-mcp/test/README.md). The [model implementation](../../src/README.md) owns the actual
permission checks.

See the [test guide](../README.md) for the wider context.

## How to run or test it

Prepare the services described in the [models guide](../../README.md). Run this from the repository
root.

```sh
nice -n 10 npm test -- libs/models/main/test/mcp-dispatch.test.ts
```

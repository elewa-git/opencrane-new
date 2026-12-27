# Personal ChatGPT plans

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Models and spending](../../../../README.md) › [Models](../../../README.md) › [Model and tool access](../../README.md) › [Model admission](../README.md) › Personal ChatGPT plans

**Using a personal ChatGPT plan**

Sign in to ChatGPT → **Check the account and offer** → Complete a simulated reply

A member may want to use their own ChatGPT plan for a private reply. This part confirms that
the account, sign-in and model still match the offer they accepted. Private replies
currently use a simulated provider.

## What it is responsible for

Match a plan offer to the member’s current sign-in and model. A new sign-in
requires a fresh check. Keep the member’s tokens and provider replies inside
the models process.

- Match a callback to the member and browser session that started sign-in. A sign-in
  expires after ten minutes. Restarting the models process clears pending attempts.
- Verify the OpenAI identity and required permissions before saving an encrypted grant.
  Reconnecting a different account requires a disconnect first.
- Recheck membership before saving or removing a grant. Disconnect deletes the local
  copy. The member can revoke access separately in ChatGPT.
- Renew a grant inside the models process when it has five minutes or less left. Check each
  caller's access before sharing a single renewal for the member. If OpenAI revokes access,
  the member must sign in again. A temporary failure keeps the grant. Each sign-in has its own
  private id, so a late renewal cannot restore a disconnected grant or change a newer one,
  even when the provider returns the same tokens. Check membership again before keeping a
  verified replacement after the turn's access deadline has passed.

## Main files

| File | Start here when |
| --- | --- |
| [registration.ts](../../../../chatgpt/sign-in/src/registration.ts) | Check the hosted registration and whether the client requires a secret. |
| [link.types.ts](../../../../chatgpt/link/src/link.types.ts) | See what the private account route and model checks can ask the grant store to do. |
| [link.ts](../../../../chatgpt/link/src/link.ts) | A callback expires, is repeated or races with a disconnect. |
| [plan-client.ts](../../../../chatgpt/client/src/plan-client.ts) | Follow a request from Server for account details, a plan offer or confirmation for one message. |
| [personal-plan-path.ts](../../../../chatgpt/client/src/personal-plan-path.ts) | Find the private route shared by the client and Agent Gateway. |
| [verification-options.types.ts](../../../../chatgpt/client/src/verification-options.types.ts) | Check which address and signing functions Server supplies. |
| [plan.ts](../../../../chatgpt/plan/src/plan.ts) | Check how a private message stays tied to the chosen trial or tested offer. |
| [usage.ts](../../../../chatgpt/plan/src/usage.ts) | Check which current usage windows and manual reset details reach the member. |
| [renewal.ts](../../../../chatgpt/sign-in/src/renewal.ts) | A grant is not renewed, renews twice or comes back after a disconnect. |
| [responses.types.ts](../../../../chatgpt/link/src/responses.types.ts) | Match a private reply to the original turn, deadline and dispatch record. |
| [responses.ts](../../../../chatgpt/link/src/responses.ts) | Check whether the current consent and model completed a simulated reply or hit a limit. |
| [steps.ts](steps.ts) | Check why a tool result can continue a reply only once. |
| [provider.types.ts](../../../../chatgpt/sign-in/src/provider.types.ts) | Distinguish a revoked grant from a temporary failure that leaves it usable. |
| [provider.ts](../../../../chatgpt/sign-in/src/provider.ts) | The registration, consent, signed identity or a token renewal reply needs checking. |
| [diagnostics.ts](../../../../chatgpt/plan/src/diagnostics.ts) | A failure needs reporting without exposing tokens. |

## How it connects

Server sends a signed request for one member, and Agent Gateway returns account details or a
plan offer without exposing the member's tokens.

### Business logic

```mermaid
flowchart TD
  decision{"Do the sign-in and consent match?"} -->|Yes| yesPath["Allow the simulated reply"]
  decision -->|No| noPath["Withhold the reply"]
```

- A sign-in expires after ten minutes, and restarting the models process clears pending
  attempts.
- Connecting a different account requires a disconnect first, and a late renewal cannot
  restore a removed grant.
- A temporary failure keeps the grant, while access revoked by OpenAI means signing in
  again.
- Disconnecting deletes the local copy, and the member can revoke access separately in
  ChatGPT.

<details>
<summary>Technical details</summary>

[Server](../../../../../../apps/server/src/providers/personal-plan.ts) handles
the browser session and redirects. The client in this folder runs inside Server
and sends a signed request for one member to [Agent Gateway](../gateway-commands.ts).
It leaves the browser cookie in Server and checks each reply against the requested
operation. A bad usage reading is discarded without hiding an otherwise valid offer.
The [models process](../../../../../../apps/server/src/models-main.ts) loads the private
[plan settings](../../../../../../apps/server/src/models/launch/models-route.ts).
The [account route](../../chatgpt/route.ts) verifies signed commands.
[Secrets](../../../../../secrets/chatgpt/README.md) defines the
permissions that a grant must cover at sign-in and renewal.
The [reply reader](../../../../../secrets/replies/src/connection-custody-response.ts)
limits the response size before the sign-in or renewal check reads its fields.
The [grant store](../../../../../secrets/chatgpt/src/credentials.ts) keeps tokens in encrypted files.
The [decision service](../../decision-context.ts) checks permission and spending.
It copies the checked model request for the selected plan. The reply reader
checks that request again before reading or renewing a grant. Only a matching
consent can use the simulated provider.

</details>

## How to run or test it

From the repository root, run the simulated sign-in and renewal tests.

```sh
nice -n 10 npx vitest run tests/integration/models/chatgpt/test/chatgpt-link.test.ts \
  libs/models/main/test/chatgpt-renewal.test.ts --maxWorkers=2
```

See the [account guide](../../chatgpt/README.md#how-to-run-or-test-it) for the
services needed by the route tests. To check the browser callback and private
message confirmation together, run
`nice -n 10 npx vitest run apps/server/test/models/plans/personal-plan.test.ts apps/server/test/models/plans/personal-plan-turn.test.ts`.

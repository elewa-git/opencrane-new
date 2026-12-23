# Personal ChatGPT sign-in

This part of [Models](../../README.md) lets a member connect their own ChatGPT account,
check its status and disconnect it. The member keeps the same account when moving between
Account and Spending.

## What it is responsible for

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
| [route.ts](route.ts) | A signed account command or private plan confirmation fails the access check. |
| [link.ts](link.ts) | A callback expires, is repeated or races with a disconnect. |
| [plan.ts](plan.ts) | Check how a private message stays tied to the chosen trial or tested offer. |
| [usage.ts](usage.ts) | Check which current usage windows and manual reset details reach the member. |
| [renewal.ts](renewal.ts) | A grant is not renewed, renews twice or comes back after a disconnect. |
| [responses.ts](responses.ts) | Check whether the current consent and model completed a simulated reply or hit a limit. |
| [stand-in.ts](stand-in.ts) | Check which text, tool requests and payer reach the computer. |
| [steps.ts](steps.ts) | Check why a tool result can continue a reply only once. |
| [provider.ts](provider.ts) | The registration, consent, signed identity or a token renewal reply needs checking. |
| [credentials.ts](credentials.ts) | A stored grant cannot be read, replaced or removed. |
| [diagnostics.ts](diagnostics.ts) | A failure needs reporting without exposing tokens. |

## How it connects

The [models decision server](../decision.ts) receives a signed command on `/personal-plan`.
[Auth](../../../auth/README.md) verifies the command for the `chatgpt-link` audience.
[Member authority](../member-authority.ts) checks access in the same silo.
With a simulated provider, a linked member can request a trial. One store handles
linking, checking plan availability, confirming the payer and sending private replies.
Only a completed test reply qualifies the current account and model.
The same check identifies a refusal or lost reply even on the first test.
Each offer can show current usage from the same sign-in. Signing in again requires a fresh reading.

The browser receives a sign-in URL or a status and, when available, a verified email.
The tokens stay in the models process and its private storage. Renewal returns only what
happened. In offline tests the [decision service](../decision-context.ts) asks the budget
actor to allow each private model request. The models process reads the stored grant
and checks the turn’s permissions and Memory. Just before sending, it checks the original
time limit again. A member can disconnect while waiting for the simulated provider to
reply. A confirmed usage limit may apply only to this app. The result includes a link
to Manage usage. Temporary failures and lost replies leave the grant in place.

The computer sends tool calls through its proxy and AgentGateway. Memory checks who can
read or change each fact. A completed request for tools lets the computer send their
results back to the same plan once. The provider cannot run a tool itself. A lost call
never repeats or switches payer. Live chats still use the organisation’s provider.

See [registration and storage settings](../../README.robot.md#chatgpt-account-linking)
before enabling sign-in.

## How to run or test it

Run the sign-in tests from the repository root. They use a simulated OpenAI provider
and temporary encrypted files. No personal account is needed.

```sh
nice -n 10 npx vitest run libs/models/test/chatgpt-link.test.ts \
  libs/models/test/chatgpt-renewal.test.ts --maxWorkers=2
```

With the [Models test services](../../README.robot.md#run-and-test) available, check
that a command for another silo is refused and that removing a member blocks a pending write.

```sh
nice -n 10 npx vitest run libs/models/test/personal-plan-route.test.ts --maxWorkers=2
```

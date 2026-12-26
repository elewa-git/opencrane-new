# Personal ChatGPT sign-in

This part of [Models](../../README.md) lets a member connect their own ChatGPT account,
check its status and disconnect it. The member keeps the same account when moving between
Account and Spending.

## What it is responsible for

This folder handles signed requests and sends simulated replies.
[Secrets](../../../../secrets/main/src/custody/chatgpt/README.md) keeps the encrypted grant. [Personal plan checks](../admission/chatgpt/README.md) decide which account
and offer apply.

## Main files

| File | Start here when |
| --- | --- |
| [route.ts](route.ts) | A signed account command or private plan confirmation fails the access check. |
| [route.types.ts](route.types.ts) | Check whether a connection can also confirm a personal plan. |
| [stand-in.ts](stand-in.ts) | Check which text, tool requests and payer reach the computer. |
| [Grant storage](../../../../secrets/main/src/custody/chatgpt/credentials.ts) | A stored grant cannot be read, replaced or removed. |

## How it connects

The [server](../../../../../apps/server/src/providers/personal-plan.ts) handles the browser request.
The [plan client](../admission/chatgpt/plan-client.ts) signs a command for one member.
The private [Agent Gateway listener](../admission/gateway-commands.ts) receives the command on `/personal-plan`.
[Auth](../../../../auth/README.md) verifies the command for the `chatgpt-link` audience.
[People](../../../../people/README.md) checks membership in the same installation.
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

See [registration and storage settings](README.robot.md#chatgpt-account-linking)
before enabling sign-in.

## How to run or test it

Run the sign-in tests from the repository root. They use a simulated OpenAI provider
and temporary encrypted files. No personal account is needed.

```sh
nice -n 10 npx vitest run libs/models/main/test/chatgpt-link.test.ts \
  libs/models/main/test/chatgpt-renewal.test.ts --maxWorkers=2
```

With the [Models test services](../../README.robot.md#run-and-test) available, check
that a command for another silo is refused and that removing a member blocks a pending write.

```sh
nice -n 10 npx vitest run libs/models/main/test/personal-plan-route.test.ts --maxWorkers=2
```

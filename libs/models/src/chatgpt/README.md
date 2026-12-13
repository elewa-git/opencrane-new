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

## Main files

| File | Start here when |
| --- | --- |
| [route.ts](route.ts) | A command fails the access check. |
| [link.ts](link.ts) | A callback expires, is repeated or races with a disconnect. |
| [provider.ts](provider.ts) | The registration, consent or signed identity needs checking. |
| [credentials.ts](credentials.ts) | A stored grant cannot be read, replaced or removed. |
| [diagnostics.ts](diagnostics.ts) | A failure needs reporting without exposing tokens. |

## How it connects

The [models decision server](../decision.ts) receives a signed command on `/personal-plan`.
[Auth](../../../auth/README.md) verifies the command for the `chatgpt-link` audience.
[Member authority](../member-authority.ts) checks access in the same silo.

The browser receives a sign-in URL or a status and, when available, a verified email.
The tokens stay in the models process and its private storage. This flow does not send
model requests, read plan quotas or change the organisation’s provider.

See [registration and storage settings](../../README.robot.md#chatgpt-account-linking)
before enabling sign-in.

## How to run or test it

Run the sign-in tests from the repository root. They use a simulated OpenAI provider
and temporary encrypted files. No personal account is needed.

```sh
nice -n 10 npx vitest run libs/models/test/chatgpt-link.test.ts --maxWorkers=2
```

With the [Models test services](../../README.robot.md#run-and-test) available, check
that a command for another silo is refused and that removing a member blocks a pending write.

```sh
nice -n 10 npx vitest run libs/models/test/personal-plan-route.test.ts --maxWorkers=2
```

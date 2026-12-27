# Personal ChatGPT grants

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Secrets](../../../../README.md) › [Main](../../../README.md) › [Private credential operations](../../README.md) › [Credential storage](../README.md) › Personal ChatGPT grants

**Linking a ChatGPT plan**

Check the sign-in response → **Save the member's grant** → Use it in their conversations

A member can link a ChatGPT plan for their own conversations. The resulting grant is kept in
an encrypted private file tied to that member and the registered client, so it is not used
for someone else.

## What it is responsible for

Keep the grant in a private file. Check the member and client named by the file
before use. Save or remove one grant at a time for each member. Models checks the registration
and the sign-in response before the store can save a grant.

## Main files

- [credentials.ts](credentials.ts) checks, replaces and removes an encrypted grant.
- [schema.ts](schema.ts) checks the grant and lists the required permissions.

## How it connects

Models checks the client registration and sign-in response before a grant can be saved. It
also supplies the settings used to find and check that grant.

[Models](../../../../../models/main/src/admission/chatgpt/README.md) supplies the
settings after checking the client registration. The [grant store](credentials.ts)
uses the directory to locate a private file and the client ID to check its intended audience.

The [private file checks](../../../../files/README.robot.md) distinguish a missing
grant from a file the service could not read. Only a missing file means the member
has no linked account.

### Business logic

- The member and client named in the file must match before the grant is used.
- Only one save or removal runs at a time for each member.
- A missing file means no account is linked, while an unreadable file is treated as a
  separate problem.

## How to run or test it

From the repository root, run the linking and renewal tests with a simulated provider.

```sh
nice -n 10 npx vitest run libs/models/main/test/chatgpt-link.test.ts libs/models/main/test/chatgpt-renewal.test.ts
```

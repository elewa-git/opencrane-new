# Personal ChatGPT grants

A member can link a ChatGPT plan for their own conversations.
The registered client and the member’s identity determine which grant they can use.

## What it is responsible for

Describe the saved grant and the permissions the provider must return at sign-in
and renewal. Models checks the registration
and the sign-in response before the store can save a grant.

## Main files

- [schema.ts](schema.ts) checks the grant and lists the required permissions.

## How it connects

[Models](../../../../../models/main/src/admission/chatgpt/README.md) supplies the
settings after checking the client registration. The [grant store](../../../../../models/main/src/chatgpt/credentials.ts)
uses the directory to locate a private file and the client ID to check its intended audience.

## How to run or test it

From the repository root, run the linking and renewal tests with a simulated provider.

```sh
nice -n 10 npx vitest run libs/models/main/test/chatgpt-link.test.ts libs/models/main/test/chatgpt-renewal.test.ts
```

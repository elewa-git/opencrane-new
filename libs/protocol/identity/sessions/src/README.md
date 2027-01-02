# Identity reply checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Identity replies](../../README.md) › [Sign-in and first ownership](../README.md) › Identity reply checks

**Signing in to OpenCrane**

Server replies about the session → **Keep the fields this page needs** → Web shows the page or an explanation

A returning tab only needs to know whether someone is signed in. A setup form may also need
a name to suggest. These checks keep the details suited to each page and recognise the
result of a first ownership claim.

## What it is responsible for

Keep only the fields needed to check a sign-in or suggest a name. Reject
a claim result the website does not understand.

## Main files

[Identity](identity.ts) defines both session checks, the first-owner
results and the refusal reasons the website recognises.
[Sign-in](sign-in.ts) names the browser paths and the rejection codes that
select an explanation. Web supplies the wording.

## How it connects

Web applies the checks after reading the HTTP reply, then supplies the wording for any
refusal.

[Web](../../../../../apps/web/state/identity/README.md) applies these
checks after reading the HTTP reply. The server decides who has access.

### Business logic

```mermaid
flowchart TD
  decision{"Does Web understand the claim result?"} -->|Yes| yesPath["Show the next step or refusal reason"]
  decision -->|No| noPath["Reject the reply"]
```

- Each page keeps only the session fields it needs.
- A claim result that the website does not understand is rejected.
- Shared rejection codes select an explanation, while the server decides who has access.

## How to run or test it

Follow the [package checks](../README.md#how-to-run-or-test-it).

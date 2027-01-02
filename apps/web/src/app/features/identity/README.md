# Identity

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Website features](../README.md) › Identity

**Joining an organisation**

Open OpenCrane → **Prove who you are** → Set up an assistant or workspace

OpenCrane needs to know who someone is before letting them into an organisation. A new
installation also needs its first owner. These pages cover company sign-in, setting up that
owner and signing out.

## What it is responsible for

Show the steps a person can take with the account the browser is using.
Server checks that account before it records any change.

## Main files

[Sign-in](sign-in/README.md) offers company sign-in and checks whether a
signed-in member needs to finish setting up their assistant.

[First-owner setup](claim/README.md) checks sign-in before accepting the installer's
one-time code. A successful claim offers model setup and the workspace.

[Sign-out](elements/README.md) stops private updates in each tab before
ending the browser session.

## How it connects

The website opens the right page for the requested address, and the server checks the
current session before recording any change.

[Page selection](../../README.md) opens a screen for the requested address.
[Server](../../../../../server/README.md) checks the current session and
decides whether the installation can still be claimed.

### Business logic

```mermaid
flowchart TD
  decision{"Can it still be claimed?"} -->|Yes| yesPath["Check sign-in and the code"]
  decision -->|No| noPath["Refuse the claim"]
```

- A signed-in member is checked to see whether their assistant still needs setting up.
- The installer's one-time code is accepted only after sign-in, and a successful claim
  offers model setup and the workspace.
- Signing out stops private updates in each tab before the browser session ends.

## How to run or test it

Run the identity screen tests from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/identity/**/*.spec.ts'
```

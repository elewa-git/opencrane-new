# Tools

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Website features](../README.md) › Tools

**Making an app available to assistants**

Find and register an app → **Review its tools and set rules** → Members connect accounts and choose assistants

An assistant may need an outside app to do its work, and someone must decide what it can do
there. This area takes an administrator from finding the app to choosing its rules and
audience. Members then connect their accounts and choose which assistants may use them.

## What it is responsible for

- Show the register and explain why a tool is available or paused.
- Check an address or a package before asking an administrator to review its tools.
- Keep the selected rules and audience with the settings being reviewed.
- Follow the original change after a lost reply and show whether it took effect.

## Main files

[Integrations](integrations/README.md) shows the register, server details and
changes to a tool list. [Installation](installation/README.md) starts a
registration. [Policy](policy/README.md) lets an administrator choose rules and
review access. [Personal connections](personal/README.md) let a member
find an app, choose an account and decide which assistants may use it.
[Approval cards](approvals/README.md) let the requester review a particular
action in chat and check the outcome if the reply is lost.
[Shared controls](elements/README.md) show the steps,
a loss of access and requests for additional tools.

## How it connects

Server checks access and records each change, and the screens show the confirmed result.

[Page selection](../../README.md) opens the register under `/org/integrations`
and My tools under `/account/tools`.
Each page uses [Web state](../../../../state/tools/README.md) for requests,
drafts and confirmed results. A screen keeps keyboard focus and renders
the current status.
[Server](../../../../../server/src/integrations/README.md) checks access and
records the change. [Protocol](../../../../../../libs/protocol/README.md)
defines the replies. [My tools](personal/my-tools.component.ts)
uses the same request panel as the register to show a member’s own requests.

### Business logic

- Registering an app alone gives nobody permission to use its tools.
- The requester reviews a particular action in chat when approval is needed.
- After a lost reply, the page follows the original change and shows whether it took effect.

## How to run or test it

Run the screen tests from the repository root. The application tests include
the register, access explanations and links to the other screens.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='src/app/features/tools/**/*.spec.ts' --include='src/app/app.component.spec.ts' \
  --include='../state/tools/**/*.spec.ts'
```

# Tools

An administrator finds an app, checks which tools it offers and decides how
people and assistants may use them. Registering a server starts that work.
A successful registration alone gives nobody permission to call a tool.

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

[Page selection](../../README.md) opens the register under `/org/integrations`
and My tools under `/account/tools`.
Each page uses [Web state](../../../../state/tools/README.md) for requests,
drafts and confirmed results. A screen keeps keyboard focus and renders
the current status.
[Server](../../../../../server/src/integrations/README.md) checks access and
records the change. [Protocol](../../../../../../libs/protocol/README.md)
defines the replies. [My tools](personal/my-tools.component.ts)
uses the same request panel as the register to show a member’s own requests.

## How to run or test it

Run the screen tests from the repository root. The application tests include
the register, access explanations and links to the other screens.

```sh
nice -n 10 npm test -w apps/web -- --watch=false \
  --include='src/app/features/tools/**/*.spec.ts' --include='src/app/app.component.spec.ts' \
  --include='../state/tools/**/*.spec.ts'
```

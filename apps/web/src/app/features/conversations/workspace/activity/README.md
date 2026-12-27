# Tool activity in the transcript

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Assistant workspace](../README.md) › Tool activity in the transcript

**Reviewing an assistant's work**

Ask the assistant for help → **See what it did** → Open the recorded details

When an assistant uses a tool, the person reading the chat may want to know what happened.
Each activity line gives a plain label and the recorded result. Opening it shows more detail
for anyone who wants to check.

## What it is responsible for

Show the safe label and result of a tool call. Keep masked commands hidden
until expanded. Leave approval and refusal to the review controls.

## Main files

The [activity line](tool-activity-line.component.ts) displays the recorded result.
The [details styles](tool-details.css) belong to the workspace drawer.

## How it connects

The workspace supplies a checked record for each line and opens the details when a member
asks for them.

The [workspace](../workspace.component.ts) supplies a checked record and
handles the request to open it. The [approval controls](../../../tools/approvals/README.md)
show any outstanding decision.

### Business logic

```mermaid
flowchart TD
  decision{"Does the member expand the line?"} -->|Yes| yesPath["Show recorded details"]
  decision -->|No| noPath["Keep the short label"]
```

- Masked commands stay hidden until the member expands the line.
- Approving or refusing an action happens in the separate review controls, which show any
  decision still waiting.

## How to run or test it

Run the [activity line checks](tool-activity-line.component.spec.ts) for keyboard
access and recorded refusals. The [panel checks](../panel/README.md) cover focus
when opening the same call from Activity.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/activity/**/*.spec.ts'
```

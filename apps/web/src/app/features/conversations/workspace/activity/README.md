# Tool activity in the transcript

Explain what an assistant did and let the member open the recorded details.

## What it is responsible for

Show the safe label and result of a tool call. Keep masked commands hidden
until expanded. Leave approval and refusal to the review controls.

## Main files

The [activity line](tool-activity-line.component.ts) displays the recorded result.
The [details styles](tool-details.css) belong to the workspace drawer.

## How it connects

The [workspace](../workspace.component.ts) supplies a checked record and
handles the request to open it. The [approval controls](../../../tools/approvals/README.md)
show any outstanding decision.

## How to run or test it

Run the [activity line checks](tool-activity-line.component.spec.ts) for keyboard
access and recorded refusals. The [panel checks](../panel/README.md) cover focus
when opening the same call from Activity.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/activity/**/*.spec.ts'
```

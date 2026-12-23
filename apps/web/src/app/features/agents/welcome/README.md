# Welcome survey

At `/welcome/survey`, people choose a name, describe their work and say how
they want their assistant to write and which tasks it could help with.

## What it is responsible for

- Open the first unfinished step and let people revisit saved answers.
- Check a save before showing the next step. If the reply is lost, check
  whether the server saved the answer before offering another action.
- Explain when changing an earlier answer will clear later ones.
- Open the workspace once the server confirms a request to skip setup.

## Main files

| File | What it does |
| --- | --- |
| [survey.component.ts](survey.component.ts) | Shows the current step, forwards form values and moves keyboard focus. |
| [survey.component.html](survey.component.html) and [survey.component.css](survey.component.css) | Show the form and its messages. |
| [Survey store](../../../../../state/onboarding/README.md) | Reads progress and groups, keeps drafts and checks save results. |

## How it connects

[The website](../../../app.ts) opens this screen. The server confirms which
answers it saved. [Protocol](../../../../../../../libs/protocol/agents/onboarding/README.md)
checks the reply before the store restores saved answers. If the page
closes, the store cancels pending requests. The form reads the store’s signals
and asks it to apply edits. The last step links to [persona review](../../../welcome/README.md).
[The survey contract](README.robot.md) describes the requests and replies.

## How to run or test it

Run the three survey specifications from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/survey*.spec.ts'
```

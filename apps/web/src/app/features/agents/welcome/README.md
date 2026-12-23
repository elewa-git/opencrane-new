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
| [survey.component.ts](survey.component.ts) | Loads progress, presents each step and checks the result of a save. |
| [survey.component.html](survey.component.html) and [survey.component.css](survey.component.css) | Show the form and its messages. |
| [survey-name.ts](survey-name.ts) | Keeps a typed name when the suggested name arrives late. |
| [survey-work.ts](survey-work.ts) | Checks the description and reads current groups. |
| [survey-choices.ts](survey-choices.ts) | Handles writing preferences and tasks. |

## How it connects

[The website](../../../app.ts) opens this screen. The server confirms which
answers it saved. [Protocol](../../../../../../../libs/protocol/agents/onboarding/README.md)
checks the fields of each saved answer before the screen restores it.
The last step links to [persona review](../../../welcome/README.md).
[The survey contract](README.robot.md) describes the requests and replies.

## How to run or test it

Run the three survey specifications from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/survey*.spec.ts'
```

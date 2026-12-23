# Welcome survey drafts

The [survey screen](../../src/app/features/agents/welcome/README.md) creates
a name draft and a set of choices for each visit. They run in the browser
and use Angular signals to tell the form when an answer changes.

## What it is responsible for

- Keep a typed name when the account suggestion arrives late.
- Restore saved preferences and tasks. Clear private drafts when access ends.
- Check free text and compare answers so returning to a step need not repeat a save.
- Read the current groups for the work step and report a refusal to the screen.

## Main files

| File | What it does |
| --- | --- |
| [survey-name.store.ts](survey-name.store.ts) | Holds the name and optional pronouns while a member edits them. |
| [survey-choices.store.ts](survey-choices.store.ts) | Handles style and task choices, including keyboard navigation. |
| [survey-work.ts](survey-work.ts) | Reads groups, checks work and custom task text, and compares group membership. |

## How it connects

[Protocol](../../../../libs/protocol/agents/onboarding/README.md) checks each
saved answer. The [screen](../../src/app/features/agents/welcome/survey.component.ts)
owns progress, the work description draft, saves and checks for missing replies.
The [server](../../../server/src/onboarding/README.md) confirms what it saved.
Closing the page discards temporary edits.

Suppose a member opens the work step twice. A late group list from the first
visit cannot replace the current list. If that first request reports lost
access, the screen still clears private answers. Retrying a failed group
lookup only reads the groups again.

See [website state](../README.md) for the boundary between stores and screens.

## How to run or test it

Run the [name](survey-name.store.spec.ts), [choices](survey-choices.store.spec.ts)
and [work](survey-work.spec.ts) tests directly from the repository root.
The [screen tests](../../src/app/features/agents/welcome/survey-work.spec.ts)
also cover delayed group replies and conflicts with another device.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/onboarding/**/*.spec.ts'
```

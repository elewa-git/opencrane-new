# Saved survey progress

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Protocol](../../README.md) › [Messages about assistants](../README.md) › Saved survey progress

**Setting up a personal assistant**

Save a survey answer → **Restore progress on another device** → Continue with the next step

## What this is

Someone may give their name on a phone and finish setup on a laptop. The survey then needs
the saved answers, while later screens only need to know which steps are done. These checks
read the saved progress and give each screen the part it needs.

## Where it fits

The website's progress store, persona review and welcome chat use these checks after the
server has confirmed access.

This package belongs to [assistant messages](../README.md).
[Server](../../../../apps/server/src/onboarding/routes.ts) checks access.
[Personal onboarding](../../../agents/personal/onboarding/README.md) reads the
current survey from the event log. The [Web progress store](../../../../apps/web/state/onboarding/progress/README.md)
checks the reply in memory using the validator its caller supplies.
[Onboarding](../onboarding/README.md) names the pages and saved welcome states.
[Survey](../survey/README.md) checks the content of each answer.

```mermaid
flowchart LR
  web["Web<br/>progress store"] -->|asks for progress| server["Server<br/>onboarding"]
  server -.-> personal["Personal onboarding<br/>saved changes"]
  web -.-> checks["Progress<br/>answers or step numbers"]
  chat["Welcome chat"] -.-> checks
  review["Persona review"] -.-> checks
  checks -.-> survey["Survey<br/>answer fields"]
  checks -.-> entry["Onboarding<br/>pages and welcome states"]
```

### Business logic

```mermaid
flowchart TD
  decision{"Can the saved answer be read?"} -->|Yes| yesPath["Restore the fields"]
  decision -->|No| noPath["Offer a fresh draft"]
```

- Saved steps must be in the right order, and one out-of-order step fails the whole progress
  check.
- A readable answer is restored to its form so the member can carry on.
- An unreadable answer keeps its step number, and the website can offer a fresh draft for
  correction.
- Persona review and welcome chat receive only step numbers, so their replies can leave out
  private answers.

## What it is responsible for

- Check the survey generation, position and order of the saved steps.
- Keep the step number if an answer needs to be corrected.
- Share the saved step numbers with [persona review](../persona/README.md) and [welcome chat](../welcome/README.md).

## Processes it handles

A member returns to the survey after another device has saved the name.
If Web can read that answer, it restores the fields. When the name cannot
be read, Web can still recognise the first step and offer a fresh draft.
An out-of-order step fails the whole progress check.

## How to run or test it

Check the reply before restoring a draft.

```ts
import { progressSchema } from '@opencrane/protocol-agents-progress';

const saved = progressSchema.parse(reply);
```

Run these commands from the repository root.

```sh
nice -n 10 npm run typecheck -w @opencrane/protocol-agents-progress
nice -n 10 npx vitest run --maxWorkers=1 libs/protocol/agents/progress/test
```

## Where to read more

See the [reply fields](README.robot.md), [source guide](src/README.md),
[progress examples](test/README.md) and [domain map](../../../../docs/architecture/areas.md).

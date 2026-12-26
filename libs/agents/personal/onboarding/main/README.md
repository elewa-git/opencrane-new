# Onboarding progress and writes

## What this is

Read saved progress and confirm personal onboarding changes for a member.

## Where it fits

[Server](../../../../../apps/server/src/onboarding/README.md) and the [welcome
code](../welcome/README.md) read the same personal stream. The [event
store](../../../../event-store/README.md) keeps the saved changes in NATS JetStream. Server
supplies the current member and the keys for the same silo.

```mermaid
flowchart LR
  routes["Server"] -.->|resume after sign-in| history["Onboarding history"]
  welcome["Welcome"] -.->|check saved answer| history
  history -.->|read personal stream| events["Event store"]
  survey["Survey"] -.->|save a change| append["Onboarding write"]
  welcome -.->|save a change| append
  append -.->|confirm the saved command| history
  append -.->|append once| events
```

## What it is responsible for

Save one change against the checked stream position. Read the latest survey
generation and its command references. Keep private text encrypted until an authorised
reader asks to open a specific answer or revision.

## Processes it handles

When a reply is lost, the command handler looks up the earlier receipt. A new survey
generation replaces the current steps and leaves the previous approval available to the
personal assistant.

## How to run or test it

Run from the repository root. The integration tests need NATS and a disposable PostgreSQL database.

```sh
nice -n 10 npm run typecheck -w @opencrane/agents-personal-onboarding
nice -n 10 npx vitest run apps/server/test/survey/survey-http.test.ts
```

```ts
import { surveyHistory } from '@opencrane/agents-personal-onboarding/history';
import type { OnboardingOptions } from '@opencrane/agents-personal-onboarding/options';

declare const options: OnboardingOptions;
declare const memberId: string;

const progress = await surveyHistory(options, memberId);
```

## Where to read more

- [Personal onboarding](../README.md) shows the member journey and the other packages.
- [Source guide](src/README.md) identifies the code to change.
- [Implementation details](README.robot.md) describe the checks and their limits.

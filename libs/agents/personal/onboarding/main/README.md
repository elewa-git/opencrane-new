# Onboarding progress and writes

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Agents](../../../README.md) › [Personal agents](../../README.md) › [Personal onboarding](../README.md) › Onboarding progress and writes

**Joining an organisation**

Submit a survey answer → **Save it and confirm** → Resume at the next step

## What this is

Setting up an assistant takes several steps, and a dropped connection can leave a member
unsure whether their last answer was saved. This package records each change once and works
out where the member should continue. After signing in again, they can pick up from their
saved progress.

## Where it fits

Server and the welcome code read this progress to choose what the member sees, while the
survey and welcome use it to save changes.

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

### Business logic

```mermaid
flowchart TD
  decision{"Is the id being reused for the same request?"} -->|Yes| yesPath["Return the same result"]
  decision -->|No| noPath["Report a conflict"]
```

- Each change is saved against the position that was checked, which prevents it from
  silently landing on top of newer progress.
- An earlier receipt alone does not confirm a change, because the saved request must also
  match.
- Retrying the same saved request returns the same result, while reusing its id for a
  different request causes a conflict.
- If confirmation is missing after an uncertain save, the result may be unknown, which does
  not mean the change was rejected.
- Restarting the survey replaces the current steps, while the assistant keeps using the last
  approved instructions.
- Private text is encrypted with the member's personal keys inside their saved progress, and
  stays that way until an authorised reader opens a specific answer or revision.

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

# Personal assistant instructions

## What this is

Prepare personal assistant instructions and load the version approved by its owner.

## Where it fits

[Survey commands](../survey/README.md) request the draft. The [Server chat
bridge](../../../../../apps/server/src/chat/turns/bridge-conversation.ts) requests approved
text when a personal turn starts. Both use [saved progress](../main/README.md) in the event
store.

```mermaid
flowchart LR
  survey["Survey"] -.->|build draft| persona["Persona"]
  chat["Personal chat"] -.->|read approval| persona
  persona -.->|find revision| history["Onboarding history"]
```

## What it is responsible for

Check the size and characters of a draft, the identity of the personal assistant and the
member’s current access. Leave approval and revision writes to the survey commands.

## Processes it handles

The member can change a draft or restart the survey. The assistant continues to use the last
approval until the member chooses another revision. A removed member cannot retrieve that
text.

## How to run or test it

Run from the repository root. The integration tests need NATS and a disposable PostgreSQL database.

```sh
nice -n 10 npm run typecheck -w @opencrane/agents-personal-onboarding-persona
nice -n 10 npx vitest run apps/server/test/identity/welcome/approved-persona.test.ts
```

```ts
import { checkedPersona } from '@opencrane/agents-personal-onboarding-persona/persona';

const draft = checkedPersona('Keep the weekly summary short.');
```

## Where to read more

- [Personal onboarding](../README.md) shows the member journey and the other packages.
- [Source guide](src/README.md) identifies the code to change.
- [Implementation details](README.robot.md) describe the checks and their limits.

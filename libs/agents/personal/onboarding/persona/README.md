# Personal assistant instructions

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Agents](../../../README.md) › [Personal agents](../../README.md) › [Personal onboarding](../README.md) › Personal assistant instructions

**Joining an organisation**

Prepare a draft → **Member approves a version** → Supply the approved version

## What this is

A personal assistant needs instructions that reflect what its owner wants, and the owner
should have the final say. This package turns survey answers into a draft for review. When a
personal chat starts, it supplies the version the member approved.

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

### Business logic

**What does the assistant use while I edit a draft?**

```mermaid
stateDiagram-v2
  direction LR
  state "First draft" as draft
  state "Approved" as active
  state "New draft" as edited
  [*] --> draft
  draft --> active : Approve
  active --> edited : Edit
  edited --> active : Approve
```

- Drafts are checked for size and permitted characters before they are used.
- Approved text is supplied only after checking the assistant's identity and the member's
  current access.
- Editing a draft or restarting the survey leaves the last approved version in use until the
  member approves another.
- Someone removed from the organisation can no longer retrieve the text.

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

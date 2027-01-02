# Welcome state

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website state](../README.md) › Welcome state

**Tracking welcome progress**

Find next setup page → **Keep draft and save** → Show confirmed progress

Members should be able to continue welcome without losing their place or saving the same
answer twice. This browser code holds their unfinished drafts and checks their saved
progress with the server. It clears private drafts if they lose access.

## What it is responsible for

- Check the current persona, preserve conflicting edits and confirm approval or restart.
- Resume a welcome chat and follow a saved answer until setup completes.
- Choose the next page after sign-in and wait for an accepted invitation to take effect.
- Read progress before choosing a step. Save or skip only when the form is ready.
- Check an uncertain result using the original command ID without sending it again.
- Keep a typed name when the account suggestion arrives late.
- Restore saved preferences and tasks. Clear private drafts when access ends.
- Check free text and compare answers so returning to a step need not repeat a save.
- Read the current groups for the work step and clear private answers if access ends.

## Main files

[Shared states](onboarding.types.ts) distinguish an uncertain save from
a refusal that requires the page to clear private data.

After entry, [Survey](survey/README.md), [Review](persona/README.md) and
[Chat](chat/README.md) use the same [progress reader](progress/README.md)
and [command helpers](requests/README.md).

| File | What it does |
| --- | --- |
| [entry.ts](entry.ts) | Reads the next page and checks whether access has changed. |
| [onboarding-command.ts](requests/onboarding-command.ts) | Send each command once to the route that handles its operation. |
| [onboarding-reply.ts](requests/onboarding-reply.ts) | Check a command reply with the caller’s Protocol validator before the store uses any fields. |
| [onboarding-progress.store.ts](progress/onboarding-progress.store.ts) | Reads and checks the latest saved progress. |
| [survey.store.ts](survey/survey.store.ts) | Uses that progress to choose a step, manage drafts and check saves. |
| [survey-name.store.ts](survey/drafts/survey-name.store.ts) | Holds the name and optional pronouns while a member edits them. |
| [survey-choices.store.ts](survey/drafts/survey-choices.store.ts) | Keeps the writing style and selected tasks. |
| [survey-work.ts](survey/survey-work.ts) | Reads groups, checks work and custom task text, and compares group membership. |
| [persona-review.store.ts](persona/persona-review.store.ts) | Loads the reviewed text and tracks edits, approval and restart together. |
| [persona-edit-text.ts](persona/persona-edit-text.ts) | Explains invalid private text before saving an edit. |
| [persona-review.types.ts](persona/persona-review.types.ts) | Names the pending action to check after a lost reply. |
| [welcome-chat.store.ts](chat/welcome-chat.store.ts) | Checks chat access and holds the welcome question, draft and pending command. |
| [welcome-archive.store.ts](chat/welcome-archive.store.ts) | Tracks the welcome row while a person archives or restores it. |

## How it connects

Each welcome screen starts this code when it opens and shows the progress confirmed by the
server.

### Business logic

```mermaid
flowchart TD
  decision{"Is the save result unclear?"} -->|Yes| yesPath["Check saved progress"]
  decision -->|No| noPath["Show server result"]
```

- The browser holds drafts in memory, while the server decides access and saves each change.
- If a save result is unclear, the browser checks saved progress before sending the change
  again.
- After a member accepts an invitation, the browser waits for their membership to take
  effect.

<details>
<summary>Technical details</summary>

Each [welcome screen](../../src/app/features/agents/welcome/README.md) creates
one store for each visit. It keeps drafts in browser memory and uses Angular
signals to tell the form when a reply or an edit changes what to show.

Each screen gives the progress reader its own check.
[Progress](../../../../libs/protocol/agents/progress/README.md) restores the survey
answers and the next step. Review and welcome chat keep only the step numbers.
[Persona](../../../../libs/protocol/agents/persona/README.md) checks the revision.
[Welcome chat](../../../../libs/protocol/agents/welcome/README.md) checks approval before starting.
It can also recover a missing survey generation before sending an answer.
The welcome store keeps the command ID and operation while it waits for
a receipt. If a reply is lost, it checks that ID without sending the
member’s private answer again.
The stores share one sender. For example, restarting from the persona
screen sends a survey command. Each store checks its own receipts and
decides when to clear private answers.
The progress store holds the only writable copy of confirmed
progress for this visit. It exposes a read-only signal so a local edit cannot
replace a confirmed answer. The [screen](../../src/app/features/agents/welcome/survey/survey.component.ts)
tells the store when to start and when to cancel its requests. The
[server](../../../server/src/onboarding/README.md) confirms what it saved.
After a confirmed answer the store reads progress again. After a confirmed
skip it asks the screen to open the workspace.

Suppose a member opens the work step twice. A late group list from the first
visit cannot replace the current list. If that first request reports lost
access, the store still clears private answers. Retrying a failed group
lookup only reads the groups again.

See [website state](../README.md) for the boundary between stores and screens.

</details>

### Entry after sign-in

[Sign-in](../../src/app/features/identity/sign-in/README.md), [invitation acceptance](../../src/app/features/people/invitations/README.md)
and [workspace navigation](../../src/app/README.md) all use the same request.
[Server](../../../server/src/onboarding/README.md) supplies a page name.
[Protocol](../../../../libs/protocol/agents/onboarding/README.robot.md#entry)
checks that name before the website chooses a local address. If setup is
complete or skipped, a workspace link keeps the requested address.

The browser waits briefly if the server is still applying a new membership.
The [possible outcomes](entry.types.ts) distinguish a signed-out account
from a refusal or a temporary failure. If a check fails, the browser logs the
page and failure category without including the destination or error text.
Leaving the page stops the wait. See the
[entry contract](../../src/app/features/agents/welcome/README.robot.md#entry-after-sign-in)
for the responses that allow another read.

## How to run or test it

The [entry tests](entry.spec.ts) cover access, retries and the ten-second deadline.
The [progress tests](progress/onboarding-progress.store.spec.ts) check cancellation
and invalid replies. The [survey tests](survey/survey.store.spec.ts) check that
signals are read-only and separate visits have independent drafts.
The [review tests](persona/persona-review.store.spec.ts) check that a private edit cannot
reach another visit and that closing the screen stops the next request.
The [chat tests](chat/welcome-chat.store.spec.ts) check that the store only reads
missing progress when a saved question needs it and ignores late replies.
The [archive tests](chat/welcome-archive.store.spec.ts) cover saving an archive
choice and checking the outcome of a lost reply.
Run the [name](survey/drafts/survey-name.store.spec.ts), [choices](survey/drafts/survey-choices.store.spec.ts)
and [work](survey/survey-work.spec.ts) tests directly from the repository root.
The [screen tests](../../src/app/features/agents/welcome/survey/test/survey-work.spec.ts)
also cover delayed group replies and conflicts with another device.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='../state/onboarding/**/*.spec.ts'
```

# Onboarding

This folder shows a member's Account and saves their welcome survey, persona revisions and scripted welcome. Reloading
restores all three. Sign-in checks where the member left off. Private answers and persona text are encrypted. A member can
approve one saved version for their personal assistant's identity. The chat bridge
loads that version for personal Memory-free turns. Saving does not start an
assistant or spend money.

## What it is responsible for

- Shows the signed-in member their role, assistant status and sign-in details. Shows group
  memberships once the group tables have caught up.
- Links to the survey or persona review when onboarding is available.
- Reads confirmed progress from the member's saved history.
- Sends members to their next unfinished step when they sign in.
- Saves the choice to skip the survey so future sign-ins go to the workspace.
- Saves each of the four steps only after the preceding step is confirmed.
- Clears later current answers when an earlier answer changes.
- Restarts the survey without deleting its encrypted history.
- Checks membership of groups selected in the survey.
- Returns the original saved confirmation when a reply is lost.
- Builds the same first persona from the same saved answers and keeps every edited version.
- Lists revision dates and opens one version for its member after an access check.
- Approves the exact current version and shows its saved time and original receipt.
- Opens the approved version for its owner's personal assistant after checking membership.
- Starts one saved welcome from the member's actual assistant assignment. The
  welcome read shows the same assignment fact and the next required survey or
  persona step before the person chooses a start.
- Saves the next scripted answer and shows it as pending until a worker confirms completion.
- Shows a completed welcome as read-only after survey or assistant changes.
- Saves and restores the member's welcome archive choice without starting a chat.

Reads of private answers check current membership after loading, before opening the answers.
Opening a persona revision loads that version before checking membership. Writes
finish history loading before the short access check. Each accepted request saves
one record. Repeated requests check membership again after loading the original
receipt, before comparing private content. Changed retries and competing edits
are refused; an uncertain save stays unknown until its original result can be
read. Generating a persona also checks membership before opening saved answers.
These requests use the member's personal encryption keys rather than conversation
keys.
Approval keeps its chosen version after a later edit or survey restart. It does
not change assistant settings or grants.
The welcome starts no assistant turn or computer. Its final answer stays pending
until a worker confirms the saved answer. Completion keeps the original words.

## Main files

| File | What it does |
| --- | --- |
| [account.ts](account.ts) | Returns the signed-in member’s account facts and setup link. |
| [routes.ts](routes.ts) | Serves the next sign-in page, progress, saves and original results. |
| [commands.ts](commands.ts) | Checks step order, revision versions and repeated requests before saving. |
| [history.ts](history.ts) | Reads saved history and opens authorised encrypted answers. |
| [persona.ts](persona.ts) | Builds the first persona from saved survey answers. |
| [approved-persona.ts](approved-persona.ts) | Loads the approved identity for a personal chat. |
| [welcome.ts](welcome.ts) | Checks the assignment, start and next answer. |
| [archive.ts](archive.ts) | Saves and checks the completed welcome's archive choice. |
| [script.ts](../../../../libs/agents/src/personal/onboarding/welcome/script.ts) | Keeps the ordered questions for each saved script version. |

## How it connects

The website sends Account, survey, persona and welcome requests to the server. This folder checks
membership and saves each change in the member's personal event history.

```mermaid
flowchart LR
  web[Website] --> onboarding[Account and welcome routes]
  onboarding --> access[Session, membership and group checks]
  onboarding -.-> agents[Agents welcome questions]
  onboarding --> events[Personal events]
  workers[Background workers] -->|confirm saved answer| events
  events --> tables[Read tables]
  onboarding -->|loads approved persona| bridge[Chat bridge]
```

The [server](../../README.md) registers these requests for the [website](../../../web/README.md). [Members](../members/README.md) checks who is asking; [chat access helpers](../chat/README.md) supply membership checks without starting a chat. Shared [event rules](../../../../libs/events/README.md) define the saved answers. The server can create a member’s first key when it saves their first answer.

Browse [all server entry points and request handlers](../README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/account-http.test.ts apps/server/test/approved-persona.test.ts
```

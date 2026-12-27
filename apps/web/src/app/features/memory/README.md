# Memory

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Website features](../README.md) › Memory

**Managing what an assistant remembers**

Open a chat session → **Find and review a fact** → Correct or forget it

An assistant may rely on a saved fact that is out of date or no longer wanted. The Memory
panel lets people search the facts they may read, see where they came from and add new ones.
They can also correct a fact or forget one of their own.

## What it is responsible for

Memory shows “Setting up your memory...” while saved membership permissions are
still being applied. It retries reads for up to 30 seconds, then shows the usual
unavailable message. Refused access and other errors appear straight away.

- Lists permitted memory scopes, meaning whose saved facts are shown, with search and more pages.
- Reads a fact and its source status separately, and links to a source conversation when permitted.
- Checks text before saving, offers preferences only in personal memory and confirms a saved fact with the server's result.
- Waits briefly for a saved correction to appear. Edit and Forget stay visible but disabled
  during this wait. Temporary read failures offer another refresh without repeating the correction.
- Reviews a forget request, hides the fact when confirmed and shows whether cleanup is pending, complete or unavailable.
- Keeps unresolved requests available for status checks, including when another fact is opened.
- Clears drafts and protected details when access, the selected scope or the person asking changes. Memory content is not kept in browser storage.

## Main files

| File | What it does |
| --- | --- |
| `memory-panel.component.*` | Pass the session to the [panel store](../../../../state/memory/memory-panel.store.ts), display results and pass keyboard actions to [dialog focus](../../../../state/dialogs/README.md). |
| [Memory state](../../../../state/memory/README.md) | Check read replies, label sources and distinguish a completed save from an uncertain one. |
| [Edit dialog](edit/README.md) | Show the review form and the [editor store](../../../../state/memory/edit/memory-edit.store.ts) result. |
| [Forget dialog](forget/README.md), [keyboard and focus controls](memory-controls.ts) | Show the removal review and restore focus after the [store](../../../../state/memory/forget/memory-forget.store.ts) confirms removal. |

## How it connects

Chat supplies the current session, and the server decides which facts the person may read or
change.

[Chat](../conversations/workspace/README.md) supplies the current session context.
The [Memory stores](../../../../state/memory/README.md) own each visit and its
requests. They clear the previous person's data before reading another scope.
[Memory controls](memory-controls.ts) use the fact kinds from
[Protocol](../../../../../../libs/protocol/memory/reads/README.md) for both
the selector and the labels on saved facts.
[Shared dialogs](../../elements/dialogs/README.md) contain the forms.
[The server](../../../../../server/README.md) decides which facts may be read or changed.
Undo and group or assistant-notes editing and forgetting have no controls here.

Browse [all website pages and shared controls](../../README.md).

### Business logic

```mermaid
flowchart TD
  decision{"Is removal confirmed?"} -->|Yes| yesPath["Hide the fact"]
  decision -->|No| noPath["Keep request for checking"]
```

- While membership permissions are being applied, the panel retries reads for up to 30
  seconds before showing the unavailable message. Refused access and other errors appear
  straight away.
- After a correction is saved, Edit and Forget stay disabled while the panel waits briefly
  for it to appear. A failed read can be refreshed without repeating the correction.
- A forgotten fact is hidden once removal is confirmed. The panel then shows whether cleanup
  is pending, complete or unavailable.
- Requests with an uncertain result stay available for checking, even after another fact is
  opened.
- Drafts and protected details are cleared when access, the selected scope or the person
  changes.
- This panel has no undo button. It also has no controls for editing or forgetting group
  facts or assistant notes.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/memory/**/*.spec.ts'
```

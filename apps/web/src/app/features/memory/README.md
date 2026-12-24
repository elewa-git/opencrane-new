# Memory

This folder shows the Memory panel inside a chat session. People can search saved facts
they may read, inspect their sources, remember a fact, correct it and forget one of their
own facts.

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
| `memory-panel.component.*` | Pass the session to the [panel store](../../../../state/memory/memory-panel.store.ts), display results and pass keyboard actions to [dialog focus](../../../../state/memory/focus/README.md). |
| [Memory state](../../../../state/memory/README.md) | Check read replies, label sources and distinguish a completed save from an uncertain one. |
| [Edit dialog](edit/README.md) | Show the review form and the [editor store](../../../../state/memory/edit/memory-edit.store.ts) result. |
| [Forget dialog](forget/README.md), [keyboard and focus controls](memory-controls.ts) | Show the removal review and restore focus after the [store](../../../../state/memory/forget/memory-forget.store.ts) confirms removal. |

## How it connects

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

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/memory/**/*.spec.ts'
```

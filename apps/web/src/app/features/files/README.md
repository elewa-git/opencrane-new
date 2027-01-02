# Files in the website

[OpenCrane](../../../../../../README.md) › [Applications](../../../../../README.md) › [Web](../../../../README.md) › [Website startup and styles](../../../README.md) › [Website pages](../../README.md) › [Website features](../README.md) › Files in the website

**Sharing files in a conversation**

Receive a file → **Inspect it in the chat** → Continue the conversation

Leaving a chat to look at a screenshot or document breaks someone's flow. These screens show
the file as a card and open it in a dialog over the conversation.

## What it is responsible for

Show the file within the limits of the current conversation. Explain when a
preview needs a fresh access check or the file cannot be displayed.

## Main files

The [file card](card/conversation-file-card.component.ts) shows a thumbnail and
offers a [retry](../../../../state/files/preview/thumbnail.store.ts) when a preview fails. [File drops](file-drop.directive.ts)
send selected files to the composer when the [drop store](../../../../state/files/file-drop.store.ts)
confirms that the chat and layout allow them.

[Preview](preview/README.md) opens the file in a dialog and releases local file data on close.

## How it connects

Chat supplies the file and its conversation, and the server decides whether this member can
read it.

[Chat](../conversations/workspace/README.md) supplies the path and conversation.
[Server](../../../../../server/src/files/README.md) decides whether this
member can read the file. The browser keeps its copy only for the preview.

### Business logic

```mermaid
flowchart TD
  decision{"Can the file be displayed?"} -->|Yes| yesPath["Show the preview"]
  decision -->|No| noPath["Explain the problem"]
```

- Dropped files reach the message composer only when the chat and layout allow them.
- A failed thumbnail can be tried again.
- The screen explains when a preview needs a fresh access check or the file cannot be
  displayed.
- The browser releases its copy when the preview closes.

## How to run or test it

Run the file screen tests from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/files/**/*.spec.ts'
```

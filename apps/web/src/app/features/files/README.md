# Files in the website

A member can inspect a file or screenshot without leaving the conversation.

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

[Chat](../conversations/workspace/README.md) supplies the path and conversation.
[Server](../../../../../server/src/files/README.md) decides whether this
member can read the file. The browser keeps its copy only for the preview.

## How to run or test it

Run the file screen tests from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/files/**/*.spec.ts'
```

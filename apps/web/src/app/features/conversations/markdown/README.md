# Message formatting

Read a formatted reply, copy a code sample or open a file without leaving the conversation.

## What it is responsible for

Assistant replies show Markdown headings, lists, quotes, inline formatting and code.
Code blocks have a copy button. Members' messages use the same inline formatting
and safe links, while headings and lists stay as typed.
Bare HTTPS and `www.` addresses and email addresses become links. Trailing punctuation
stays outside the link. Web and email links open in a new tab. Links to this app
open the requested page without reloading the website. Shared workspace paths,
written bare or as Markdown links, open that file's preview. Other local file links
show a plain note without a link or path. In an assistant reply, Share asks the
assistant to send a fresh copy to the chat. It waits until the message box is clear
and the session can accept a request. The normal file checks still apply.
Unsafe schemes stay text.
Code spans and blocks keep addresses as code. Long links wrap on phones.
HTML stays text. Mermaid diagrams appear as images once their code block closes.
[Drawing](diagrams/README.md) happens in a separate browser document with network access
blocked. The workspace accepts a result only from that document for the requested diagram.
Removing a private reply cancels its drawing and discards the document.
An unfinished, oversized or unsupported diagram keeps its source and copy button. Citations still open the existing preview.

## Main files

The [parser](parsing/README.md) describes formatting for the
[message template](assistant-markdown.component.html). The
[message component](assistant-markdown.component.ts) checks file names
against the files available to this conversation. The
[diagram component](diagrams/mermaid-diagram.component.ts) keeps the source available
if the drawing fails. The [clipboard helper](../../../core/clipboard.ts) asks
the browser to copy code. [Feedback](../../../../../state/conversations/markdown/reply-clipboard.store.ts)
stays beside the matching code. Closing a private reply clears its feedback.
The [image conversion](../../../../../state/conversations/markdown/diagram.store.ts)
rejects text limit warnings before encoding the image.

## How it connects

[Assistant sessions](../workspace/README.md) and [direct chat](../direct/README.md)
use the same formatting. The [diagram frame](../../../../../public/mermaid-renderer.html)
runs the drawing code. [Cancellation](../../../../../state/conversations/markdown/cancellation/until-aborted.ts) lets the page stop waiting
if a private reply disappears.

## How to run or test it

Run the formatting, link, frame and cancellation checks from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='src/app/features/conversations/markdown/**/*.spec.ts' --include='../state/conversations/markdown/cancellation/until-aborted.spec.ts'
```

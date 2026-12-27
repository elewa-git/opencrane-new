# Files in an assistant chat

[OpenCrane](../../../../../../../../README.md) › [Applications](../../../../../../../README.md) › [Web](../../../../../../README.md) › [Website startup and styles](../../../../../README.md) › [Website pages](../../../../README.md) › [Website features](../../../README.md) › [Conversations](../../README.md) › [Assistant workspace](../README.md) › Files in an assistant chat

**Sharing files with an assistant**

Choose a file → **Check sharing and refusals** → Trust the screen's answer

Members need an honest answer when they share a file or an upload is refused. These tests
use controlled replies to check both cases. Sharing should ask the assistant for a fresh
copy and leave drafts and attachments alone. A refusal must not look like success, and file
limits need a clear explanation.

## What it is responsible for

Make sure Share asks the assistant for a fresh copy, leaves drafts and
attachments untouched and does not claim success after a refusal.

## Main files

- [File sharing](file-sharing.spec.ts) checks the original request and its retry.
- [Upload refusals](upload-refusal.spec.ts) checks how the screen explains file limits.

## How it connects

Developers run these checks after changing the workspace, its file controls or the state
that sends file requests.

These checks mount the [workspace](../workspace.component.ts) with controlled
replies. The [file controls](../../../files/README.md) present the selected files.
The [file state](../../../../../../state/files/README.md) owns the requests.

## How to run or test it

Run both checks with the Angular test runner.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/files/**/*.spec.ts'
```

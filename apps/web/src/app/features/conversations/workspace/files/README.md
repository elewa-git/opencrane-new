# Files in an assistant chat

Check how the workspace handles sharing files and refusing uploads.

## What it is responsible for

Make sure Share asks the assistant for a fresh copy, leaves drafts and
attachments untouched and does not claim success after a refusal.

## Main files

- [File sharing](file-sharing.spec.ts) checks the original request and its retry.
- [Upload refusals](upload-refusal.spec.ts) checks how the screen explains file limits.

## How it connects

These checks mount the [workspace](../workspace.component.ts) with controlled
replies. The [file controls](../../../files/README.md) present the selected files.
The [file state](../../../../../../state/files/README.md) owns the requests.

## How to run or test it

Run both checks with the Angular test runner.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/files/**/*.spec.ts'
```

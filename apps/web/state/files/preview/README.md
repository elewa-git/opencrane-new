# Private file previews

A member can preview an attachment in chat. The browser releases local file
data when the dialog closes, reloads or changes to another file.

## What it is responsible for

Read at most 20 MiB. Choose the viewer from the checked reply, keep HTML
out of the viewer and tell the workspace when to recheck access.

## Main files

The [preview store](file-preview.store.ts) reads the file and supplies
[viewer choices](file-preview.types.ts). The [thumbnail store](thumbnail.store.ts)
handles retries for one card without changing the open preview.

## How it connects

The [dialog](../../../src/app/features/files/preview/README.md) uses the store.
A [file address](../file-url.ts) identifies the requested file. Server checks
whether the member may still open it.

## How to run or test it

Run the [Files checks](../README.md#how-to-run-or-test-it). The
[preview tests](file-preview.store.spec.ts) cover size limits and cancellation.
The [card tests](../../../src/app/features/files/card/conversation-file-card.component.spec.ts)
cover focus during a thumbnail retry.

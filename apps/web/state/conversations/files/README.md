# Files in assistant messages

Keep file requests separate from an unfinished draft and its attachments.

## What it is responsible for

Check that a session can receive an upload. Ask the assistant for a fresh
copy through the existing conversation and keep the member’s draft intact.

## Main files

The [upload checks](chat-session-upload.ts) explain when the sender must wait.
The [sharing request](file-sharing.ts) uses the selected file from the workspace.

## How it connects

The [session](../session/chat-session.store.ts) supplies the selected assistant and the
current draft. The [upload state](../../files/uploads/README.md) handles delivery.

## How to run or test it

Run the [workspace file checks](../../../src/app/features/conversations/workspace/files/README.md)
to cover refusing, sharing and retrying the original request.

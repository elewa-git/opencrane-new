# Files in assistant messages

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Web](../../../README.md) › [Website state](../../README.md) › [Conversation state](../README.md) › Files in assistant messages

**Sharing files with an assistant**

Select a file → **Check that the chat can take it** → Upload it or ask for a copy

A member may want to give an assistant a document, or ask for a fresh copy of one in the
workspace. This part handles that request while leaving any half-written message intact.

## What it is responsible for

Check that a session can receive an upload. Ask the assistant for a fresh
copy through the existing conversation and keep the member’s draft intact.

## Main files

The [upload checks](chat-session-upload.ts) explain when the sender must wait.
The [sharing request](file-sharing.ts) uses the selected file from the workspace.

## How it connects

The assistant session supplies the selected assistant and current draft, and the upload
state handles delivery.

The [session](../session/chat-session.store.ts) supplies the selected assistant and the
current draft. The [upload state](../../files/uploads/README.md) handles delivery.

### Business logic

```mermaid
flowchart TD
  decision{"Can the chat accept a file?"} -->|Yes| yesPath["Start the upload"]
  decision -->|No| noPath["Explain the wait"]
```

- The sender is told when an upload has to wait.
- A request for a fresh copy goes through the existing conversation and leaves the draft and
  its attachments alone.

## How to run or test it

Run the [workspace file checks](../../../src/app/features/conversations/workspace/files/README.md)
to cover refusing, sharing and retrying the original request.

# Chat change replies

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Protocol](../../README.md) › [Chat Message Contracts](../README.md) › Chat change replies

Save a chat change → **Check the reply** → Show the result

When someone sends a message, the app needs to know whether it was saved. The reply might report a saved change or a refusal, or it might get lost on the way back. This package gives callers one shared definition of each reply, so they can recognise the result before acting on it.

For example, Web can check the reply to a sent message. A valid receipt gives it the command ID, the place of the change in sequence and the progress of the updates that follow. A valid refusal gives it a known reason.

## What this is

`@opencrane/protocol-chat-changes` is a small package of Zod schemas for chat change replies. It covers full receipts, message refusals and the short confirmation used after a lost response.

## Where it fits

The server, Web and `conversations-preferences` import this package at runtime. It uses Zod for checking and takes one refusal reason from the welcome protocol. The checks for saved status and projection progress come from the record receipts protocol.

```mermaid
flowchart LR
  server[Server] -.-> changes[protocol-chat-changes]
  web[Web] -.-> changes
  preferences[conversations-preferences] -.-> changes
  changes -.-> zod[zod]
  changes -.-> welcome[protocol-agents-welcome]
  changes -.-> receipts[protocol-record-receipts]
  reply[Reply data] -->|checked by caller| changes
  changes -->|parsed value or validation error| result[Caller handles result]
```

Dotted arrows show imports. Solid arrows show data at runtime.

### Business logic

- A full receipt confirms that a change was appended. It also shows whether the content and access (`iam`) projections are current or still applying.
- A change can be saved while its projections are still applying.
- A message refusal carries one of two reasons. Either a welcome step is required or the personal plan was refused.
- After a lost response, the caller can confirm the original message from its status and command ID alone. Projection progress has no effect on that confirmation.

The caller chooses the schema that fits the reply it expects.

```mermaid
flowchart TD
  start{What does the caller need to check?}
  start -->|Full change receipt| receipt[chatChangeSchema]
  start -->|Message refusal| refusal[chatMessageRefusalSchema]
  start -->|Original message after a lost response| saved[savedChatMessageSchema]
  receipt --> valid{Does the data match?}
  refusal --> valid
  saved --> valid
  valid -->|Yes| parsed[Use the parsed value]
  valid -->|No| error[Handle the validation error]
```

## What it is responsible for

This package defines the fields and allowed values in each reply.

Its callers save changes, check access, decide when to refuse a message and update projections. They also match a command ID to the original request and choose what to show the user.

## Processes it handles

1. **Checking a saved change.** The full receipt identifies the conversation, command, change type and sequence, along with projection progress.
2. **Checking a refusal.** The refusal schema accepts only the two known reasons.
3. **Confirming a message after a lost response.** The shorter schema checks that the status is `appended` and that a command ID is present.

## How to run or test it

This is a library, so there is no service to start. Check its types from the repository root.

```sh
nice -n 10 npm run typecheck -w libs/protocol/chat/changes
```

The package has no tests of its own.

## Where to read more

- [Technical guide](README.robot.md) covers exact fields, strictness and limitations.
- [Source guide](src/README.md) explains the source folder.

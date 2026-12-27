# Chat Context Contract

[OpenCrane](../../../../README.md) › [Shared libraries](../../../README.md) › [Protocol](../../README.md) › [Chat Message Contracts](../README.md) › Chat Context Contract

Identify the member → **Check their chat context** → Show the available chat options

## What this is

Before a person starts chatting, the web app needs to know who they are, which assistant they have and whether anything prevents a personal chat. Missing or malformed details could lead to the wrong options on screen.

This package checks that information as one reply. For example, the web app can pass the reply to `chatContextSchema` and get back a typed member, assistant, plan offer and any personal chat issue.

## Where it fits

```mermaid
flowchart LR
  server["Server"] -->|"chat context reply"| web["Web app"]
  server -.-> context["protocol-chat-context"]
  web -.-> context
  conversations["Conversations"] -.-> context
  socket["protocol-connection-socket"] -.-> context
  context -.-> zod["zod"]
  context -.-> chatgpt["protocol-models-chatgpt"]
  context -.-> providers["events-models-providers"]
  context -.-> people["events-people-membership"]
```

Dotted arrows are imports. The solid arrow is data sent at runtime.

### Business logic

Every context names a member and states their assistant, which may be null. Other details are optional and are checked when present.

```mermaid
flowchart TD
  reply["Context received"] --> base{"Member and assistant fields valid?"}
  base -->|"No"| reject["Reject the context"]
  base -->|"Yes"| extra{"Optional details present?"}
  extra -->|"No"| accept["Accept the context"]
  extra -->|"Yes"| check{"Role, plan, issue and memory details valid?"}
  check -->|"Yes"| accept
  check -->|"No"| reject
```

## What it is responsible for

- The member's identifier, display name and role
- The assistant identifier, or null when none is given
- The shape of ChatGPT plan and trial offers
- The named reasons for a personal chat issue
- The report that memory is disabled

Role assignment, plan eligibility, spending limits and memory availability are decided elsewhere. This package checks how those results are reported.

## Processes it handles

1. **Reading the chat context** checks the member, assistant and any optional details.
2. **Reading a plan offer** checks the account, offer identifier, organisation limit and any model, usage or refusal details.
3. **Reading memory status** checks a disabled report and its list of failing items.

## How to run or test it

This package is a library. Callers import its checks from `@opencrane/protocol-chat-context` and its types from `@opencrane/protocol-chat-context/types`.

```sh
nice -n 10 npm run typecheck -w libs/protocol/chat/context
nice -n 10 npx vitest run libs/protocol/chat/context
```

## Where to read more

- [Technical guide](README.robot.md)
- [Source guide](src/README.md)
- [Test guide](test/README.md)

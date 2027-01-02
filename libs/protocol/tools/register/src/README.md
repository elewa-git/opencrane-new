# Register reply checks

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Tool messages](../../README.md) › [Integration register](../README.md) › Register reply checks

**Overseeing an organisation's tool servers**

Receive the server list → **Check rows and refusals** → Display the checked register

An administrator relies on the register to see the organisation's tool servers. These checks
cover each row, the complete list and any refusal before Web displays them. They also
describe the policy that applies before an assistant asks to use a tool.

## What it is responsible for

Keep each reply strict. Treat an unread tool count separately from a count of zero.

## Main files

The [register validators](integrations.ts) check rows, complete lists and refusals.
The [availability check](availability.ts) describes the policy before an assistant asks to use it.
The [response types](integrations.types.ts) describe the checked output.

## How it connects

Web checks the full reply here and displays the resulting list or refusal.

[Shared status](../../../status/src/README.md) supplies the permitted result names.
The [Web reader](../../../../../apps/web/state/tools/register-api.ts) checks the full reply.

### Business logic

```mermaid
flowchart TD
  decision{"Has the tool list been read?"} -->|Yes| yesPath["Show the known count"]
  decision -->|No| noPath["Mark the count as unread"]
```

- Replies must follow the expected fields strictly.
- An unread tool count stays separate from a count of zero.
- A checked row does not give an assistant permission to call a tool.

## How to run or test it

Run `nice -n 10 npm run typecheck -w @opencrane/protocol-tools-register` at the root.

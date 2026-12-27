# Survey changes and approvals

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Agents](../../../../README.md) › [Personal agents](../../../README.md) › [Personal onboarding](../../README.md) › [Survey changes and approvals](../README.md) › Source

**Joining an organisation**

Answer a survey question → **Save the change once** → Review the drafted instructions

Members need to answer questions, revise their assistant's instructions, approve a version
or start again without creating duplicates. This code checks each request, protects the
private text and saves a single change.

## What it is responsible for

Check the operation against the route and the current step. Protect answers and revisions with
personal keys. Recheck access before appending to the personal stream in NATS JetStream.

## Main files

- [commands.ts](commands.ts) checks the request, protects the text and saves one change.

## How it connects

Server calls it for the signed-in member, and Persona prepares the draft that follows from
the answers.

[Server](../../../../../../apps/server/src/onboarding/README.md) supplies the authenticated
member. [Protocol](../../../../../protocol/agents/survey/README.md) checks the request fields.
The handler compares [saved progress](../../main/README.md) and asks
[Persona](../../persona/README.md) to prepare the draft.

### Business logic

```mermaid
flowchart TD
  decision{"Fits the current step?"} -->|Yes| yesPath["Protect and save it"]
  decision -->|No| noPath["Refuse the change"]
```

- The request must fit the member's current step, and access is checked again before saving.
- Answers and revisions are protected with the member's personal keys.

## How to run or test it

Use the [package commands](../README.md#how-to-run-or-test-it) from the repository root.

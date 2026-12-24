# Assistants

This folder lets admins set up an assistant that a group can share. It also shows people which shared assistants they can use, whether their computers are busy and whether they can start a chat.

## What it is responsible for

- Passes the admin's choice of name, groups and model or tool access to Agents.
- Returns the saved result or explains why the request was refused.
- Lists shared assistants visible to the person asking, with their computer status.
- Asks Agents to check both the owning group and the paying group before offering a new session.
- Returns the original saved result after a repeated request, with separate progress for the read tables and permissions.

A paying group is the group charged for the assistant's work. Each assistant has one [computer](../../../../GLOSSARY.md#computer), including a shared assistant. Creating the assistant records the choice; background workers arrange its computer. Reading or stopping an existing private chat has its own access checks in the chat folder.

## Main files

| File | What it does |
| --- | --- |
| [Agents](../../../../libs/agents/README.md) | Checks an admin's choices and saves one assistant creation record. |
| [Shared assistants](../../../../libs/agents/shared/README.md) | Checks visibility, activity and progress after creation. |
| [routes.ts](routes.ts) | Handles creation, lists, detail and saved change results. |

## How it connects

The [server](../../README.md) registers these requests. [People](../../../../libs/people/README.md) checks membership. [Chat](../chat/README.md) checks access to private sessions with shared assistants. [Read tables](../../../../libs/projections/README.md) supply computer details, while [background workers](../../../ops/README.md) apply saved changes.

Browse [all server entry points and request handlers](../README.md).

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/server/test/conversations/shared/shared-assistant.test.ts
```

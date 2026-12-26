# Personal assistant instructions

A member can review and edit a description built from their survey answers.
Approving a revision chooses which instructions the assistant may use.

## What it is responsible for

Keep drafts separate from the approved version. Check the assistant’s identity
and the member’s access before supplying the approved text to a personal chat.

## Main files

- [persona.ts](persona.ts) labels answers and checks the resulting text.
- [approved-persona.ts](approved-persona.ts) loads an approved revision and prepares the turn identity.

## How it connects

[Survey commands](../survey/commands.ts) save revisions and approvals. The
[Server chat bridge](../../../../../../apps/server/src/chat/turns/bridge-conversation.ts)
uses the approved version for eligible personal turns. An edit or a survey
restart leaves the last approval in effect.

## How to run or test it

Run from the repository root with NATS and a disposable PostgreSQL database.

```sh
nice -n 10 npx vitest run apps/server/test/identity/welcome/approved-persona.test.ts apps/server/test/memory/startup/package-memory-turn.test.ts
```

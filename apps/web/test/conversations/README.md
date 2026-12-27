# Conversation tests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website and browser tests](../README.md) › Conversation tests

**Checking the website**

Prepare saved chat rows → **Replay and use the conversation** → Compare what members see

A chat should look the same after a reload, and a private reply should reach only the right
reader. These tests check how members start, read and stop a chat. A failure could mean a
changed transcript, an incorrect outgoing message or a private reply shown to the wrong
member.

## What it is responsible for

Replay the same saved rows before and after a reload. Exercise malformed requests
without sending them to a running server. Run the browser journeys separately in
Chromium so the ordinary test jobs need no browser.

## Main files

- [Chat transcript](chat-state.test.ts) checks streamed replies, completion and stopping.
- [Conversation replay](replay-conversation.ts) lets Server tests compare the latest
  visible turn and the complete transcript before and after a restart.
- [Workspace commands](workspace-command.test.ts) check the identity and content of
  each outgoing message and read receipt.
- [Browser checks](chat-browser.test.ts) open chat, diagrams and the desktop viewer.
- [Private replies](private-reply-browser.test.ts) check what two members can read.

## How it connects

The ordinary test jobs run the checks that need no browser, while the Chromium job runs the
browser journeys separately.

The [transcript](../../state/conversations/turns/chat-state.ts) builds the rows a
member sees. The [workspace fixtures](../support/conversations/workspace/README.md)
validate the requests that these tests supply. The
[CI test groups](../../../../scripts/ci/fixture-tests.mjs) run both browser suites in the Chromium job.

## How to run or test it

Run the transcript and command checks from the repository root.

```sh
nice -n 10 npx vitest run apps/web/test/conversations/{chat-state,workspace-command}.test.ts
```

With Chromium installed, run the browser journeys separately.

```sh
nice -n 10 npx vitest run --maxWorkers=1 apps/web/test/conversations/*-browser.test.ts
```

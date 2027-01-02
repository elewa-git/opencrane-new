# Private Memory calls

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Assistant computers](../../../README.md) › [Assistant computer tests](../../README.md) › [Computer image checks](../README.md) › Private Memory calls

**Using Memory in a private turn**

Offer Memory to one private turn → **Attempt a recall or a change** → Confirm who was allowed through

An assistant may need to recall a saved item or update it during a private turn. These
checks make real Codex requests against a scripted provider and confirm that permission
applies to the right caller, thread and turn. A failure could mean that another session
reached Memory, or that a cancelled turn carried on using it.

## What it is responsible for

Start private sessions against a scripted provider. Verify that grants apply to the
right caller, thread and turn, and that a cancelled turn cannot continue.

## Main files

- [private-recall-call-native.mjs](private-recall-call-native.mjs) checks which private turns can
  recall a saved item.
- [private-recall-call-session.mjs](private-recall-call-session.mjs) supplies the scripted
  provider and tool list for a recall.
- [private-write-call-native.mjs](private-write-call-native.mjs) checks which private turns can
  update a saved item.
- [private-write-call-session.mjs](private-write-call-session.mjs) supplies the scripted provider
  and tool list for a write.

## How it connects

The read and write tests prepare reviewed tools for one caller and thread, then use the
production proxy to check what is delivered.

The [read test](../../memory/private-recall-call.test.ts) and [write test](../../memory/private-write-call.test.ts)
mount the repository in the Computer image. Both prepare the
[reviewed tools](../../../../../tests/fixtures/computer/src/memory/private-catalogue.ts)
for one caller and thread. Each probe uses the production proxy to check delivery.

## How to run or test it

With the Computer test image available, run
`nice -n 10 npx vitest run --maxWorkers=1 apps/computer/test/memory/private-{recall,write}-call.test.ts`.

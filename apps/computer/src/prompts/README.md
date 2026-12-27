# Assistant instructions

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Inside an assistant computer](../README.md) › Assistant instructions

**Giving an assistant its identity**

Server loads any approved persona → **The computer combines identity and instructions** → Codex receives the finished brief

## What this is

An assistant needs to know who it is, how its computer works and what the current session
expects. This folder holds the editable words that explain those things. When someone has an
approved persona from onboarding, it replaces the default identity.

## Where it fits

Server loads the approved persona, and the computer adds it to these instructions when it
prepares the Codex session.

This folder belongs to [assistant computers](../../README.md). The server loads
the approved persona. The computer adds these words to its Codex session settings.

```mermaid
flowchart LR
  server[Server] -->|approved persona| computer[Assistant computer]
  templates[Instruction files] --> computer
  computer -->|soul and session instructions| codex[Codex]
  computer -->|current tools| codex
```

### Business logic

```mermaid
flowchart TD
  decision{"Is there an approved persona?"} -->|Yes| yesPath["Use the approved identity"]
  decision -->|No| noPath["Use the default identity"]
```

- The computer chooses the role and environment from the admitted turn, with separate
  wording for personal and shared assistants.
- Wording also exists for unattended routines, but this does not mean scheduled routines are
  generally available.
- When an approved persona is used, the generated file is saved outside the workspace the
  assistant can write to.
- Ordinary and restricted sessions have their own descriptions of tools and limits, while
  the current external tools are supplied to Codex separately.
- Edited wording takes effect in the next built package and needs no TypeScript change.

## What it is responsible for

- Keep the default identity, tool guidance and source notice in one soul file.
- Explain how the approved persona replaces the default identity.
- Describe personal assistants, shared assistants and unattended routines.
- Describe the tools and limits of ordinary and restricted sessions.

## Processes it handles

1. **A session starts.** The computer chooses the role and environment from the
   admitted turn. It supplies the current external tools separately to Codex.
2. **A personal identity is available.** The computer adds the approved persona to
   the soul and saves the generated file outside the assistant's writable workspace.
3. **The wording changes.** The next built package contains the edited files.
   No TypeScript change is needed to edit the words.

## How to run or test it

The [computer's checks](../../README.robot.md#assistant-instructions) cover the
default and approved identities, each role and real tool execution with a stand-in model.

## Where to read more

- [Exact file roles](README.robot.md).
- [Computer settings and checks](../../README.robot.md#assistant-instructions).

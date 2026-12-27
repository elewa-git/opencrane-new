# Personal memory at turn start

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Personal memory at turn start

**Starting a private chat with memory**

Choose memory or memory-free → **Check and release the input once** → Run a fresh private turn

A personal assistant can give a more useful answer when permitted memories are ready at the
start. This record explains how a new private turn receives them after the deployment's own
checks pass. Native memory tools and delivery of private generated replies still needed
separate work.

Chat start-up joins the permitted earlier exchanges, selected memory and new message, then
releases them to the private computer thread.

## What this is

A personal assistant can start a fresh private turn when the deployment's own checks
prove that memory is permitted. The server saves the selected references before
releasing the input and its short-lived pass. An explicit memory-free choice receives
no earlier exchanges, memory block or offered tools.

## Where it fits

This connects chat starts to the existing personal memory loader and computer runner.

```mermaid
flowchart LR
  server[Server] --> chat[Chat starts]
  server --> memory[Personal memory]
  chat --> qualification[Deployment checks]
  chat --> memory
  memory -->|checked input once| computer[Private computer thread]
```

## What it is responsible for

The connection checks qualification again at admission. It combines the member's
permitted earlier exchanges, selected memory and new message without shortening them.
Changes to access, memory or the computer can refuse delivery while the pass is signed.
A lost acknowledgement cannot cause the input to be sent again.

## How it works

Only the internal computer connection receives the input. It remains in memory and
runs once in the fresh private thread. Model spending checks count the complete request.
Native memory tools and delivery of private generated replies still need separate work.
The server continues refusing to save replies from turns with memory evidence.

The [contract and checks](README.robot.md) give the exact limits and remaining qualification.

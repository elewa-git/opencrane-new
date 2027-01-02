# Executor requests

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Inside an assistant computer](../README.md) › Executor requests

**Sharing files with an assistant**

The file client needs a workspace operation → **A request goes to the local executor** → The executor returns the output

Saving an attachment or collecting a finished file means working inside the assistant's
workspace. The computer asks a local executor to do this as the workspace user. This folder
describes how the file client identifies itself, starts a process, sends input and asks for
output.

## What it is responsible for

Describe how the file client identifies itself, starts a process, sends input
and asks for output. The method name determines the required arguments.

## Main files

[Executor requests](requests.types.ts) name the socket methods and the workspace
directory shared with the worker checks. [Control](control.ts) gives the stop client
and the supervisor one socket address and a fixed path to request a receipt.

## How it connects

File delivery sends these requests. Separately, the stop client and supervisor share the
address used to ask for a receipt when the computer is stopping.

[File delivery](../files/README.md) sends the messages. [Worker checks](../workers/README.md)
recognise process starts, but keep the worker launcher disabled.

### Business logic

- The chosen method determines which arguments are required.
- Worker checks recognise process starts, but the worker launcher remains disabled.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/computer/test/output/workspace-output.test.ts
nice -n 10 npm test -- apps/computer/test/supervision/supervisor-stop.test.ts
```

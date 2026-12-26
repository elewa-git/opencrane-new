# Executor requests

Computer asks the local executor to run file operations as the workspace user.

## What it is responsible for

Describe how the file client identifies itself, starts a process, sends input
and asks for output. The method name determines the required arguments.

## Main files

[Executor requests](requests.types.ts) name the socket methods and the workspace
directory shared with the worker checks. [Control](control.ts) gives the stop client
and the supervisor one socket address and a fixed path to request a receipt.

## How it connects

[File delivery](../files/README.md) sends the messages. [Worker checks](../workers/README.md)
recognise process starts, but keep the worker launcher disabled.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/computer/test/output/workspace-output.test.ts
nice -n 10 npm test -- apps/computer/test/supervision/supervisor-stop.test.ts
```

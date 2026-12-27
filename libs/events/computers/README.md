# Computer events

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Events](../README.md) › Computer events

**Recording Computer and desktop activity**

Record Computer or desktop activity → **Check the saved record** → Use the history for recovery

An assistant works on an isolated Computer, and its saved history is used to recover that
Computer and explain desktop access. This area checks records of the Computer's state, its
tools, its turns and each desktop session. Watching the desktop is recorded separately from
taking control, which needs proof that the Computer has stopped work.

## What it is responsible for

Check the saved records used to recover a Computer and explain its desktop
access. These checks run without a live machine or a database connection.

## Main files

[Computer records](main/README.md) cover the lifecycle, tool profiles, delegated
turns and earlier changes of control. [Turn records](turns/README.md) check the
start and outcome of each task. [Viewing](viewing/README.md) checks each
read-only desktop session. [Control records](control/README.md)
describe who can send input and when a lease ends.

## How it connects

The [event registry](../main/src/bridge-events.ts) applies these checks
during writes and replay. [Computers](../../computers/README.md) decides
whether a member can see a particular desktop.

## How to run or test it

Run the [record checks](main/README.md#how-to-run-or-test-it),
[control checks](control/README.md#how-to-run-or-test-it) and
[view checks](viewing/README.md#how-to-run-or-test-it) from the repository root.
The examples distinguish changes to the Computer from
other activity recorded while it is running.

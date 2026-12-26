# Computer events

An assistant works on an isolated Computer. A member can watch its desktop
without changing whether the Computer is available for work. Taking control
requires a separate request and proof that the Computer has stopped work.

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

# Tool accounts

Prepare the personal connections a person needs for a chat turn.

## What it is responsible for

Keep tools from other servers available when one personal account needs attention.

## Main files

[prepare-oauth-tool-servers.ts](prepare-oauth-tool-servers.ts) tries each server in order.

## How it connects

The chat bridge supplies the renewal operation and checks the remaining tools before use.

## How to run or test it

Run the [bridge tests](../../README.robot.md#personal-renewal).

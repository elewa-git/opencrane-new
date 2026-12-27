# Personal agents

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Agents](../README.md) › Personal agents

**Checking a connected account**

Connect a personal account → **Ask the identity tool** → Report the connected account

A member may want to confirm which account a personal tool is connected to, so they do not
rely on the wrong one. A reviewed identity tool can report the connected account while Agent
Gateway keeps the key. This folder also holds the welcome for new members, which is a
separate job.

## What it is responsible for

Keep the original assignment with the saved welcome, even if the member gets
a computer later. Let Gateway ask the reviewed identity tool for the connected account.

## Main files

- [Onboarding](onboarding/README.md) describes how the member finishes welcome.
- [Verification](verification/README.md) checks a personal tool account without handling its key.

## How it connects

Onboarding uses the expected assistant identity from People, and Gateway runs the account
check on the member's behalf.

[People](../../people/main/README.robot.md#personal-assistant-id) checks
membership and supplies the expected personal assistant ID. Onboarding
checks the saved assignment before choosing a welcome question. The verification agent
runs inside Agent Gateway, which owns the connection and credential.

### Business logic

- Finishing the welcome does not authorise any tool.
- Checking an account shows which one is connected, but does not give permission to use it.
- The welcome keeps its original assistant assignment, even if the member gets a computer
  later.
- The account check never handles the member's key, which stays with Gateway.

## How to run or test it

Run the [HTTP and recovery tests](onboarding/README.md#how-to-run-or-test-it)
or the [identity checks](verification/README.md#how-to-run-or-test-it).

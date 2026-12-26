# Personal agents

Help a member finish welcome and check a personal tool account.

## What it is responsible for

Keep the original assignment with the saved welcome, even if the member gets
a computer later. Let Gateway ask the reviewed identity tool for the connected account.

## Main files

- [Onboarding](onboarding/README.md) describes how the member finishes welcome.
- [Verification](verification/README.md) checks a personal tool account without handling its key.

## How it connects

[People](../../people/main/README.robot.md#personal-assistant-id) checks
membership and supplies the expected personal assistant ID. Onboarding
checks the saved assignment before choosing a welcome question. The verification agent
runs inside Agent Gateway, which owns the connection and credential.

## How to run or test it

Run the [HTTP and recovery tests](onboarding/README.md#how-to-run-or-test-it)
or the [identity checks](verification/README.md#how-to-run-or-test-it).

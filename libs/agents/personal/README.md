# Personal agents

Handle the welcome for a member with or without a personal assistant.

## What it is responsible for

Keep the original assignment with the saved welcome, even if the member gets
a computer later.

## Main files

[Onboarding](onboarding/README.md) describes how the member finishes welcome.

## How it connects

[People](../../people/main/README.robot.md#personal-assistant-id) checks
membership and supplies the expected personal assistant ID. Onboarding
checks the saved assignment before choosing a welcome question.

## How to run or test it

Run the [HTTP and recovery tests](onboarding/README.md#how-to-run-or-test-it).

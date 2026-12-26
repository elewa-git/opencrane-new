# Reading private onboarding records

Check the recorded form of each personal change during welcome.

## What it is responsible for

Keep the answer fields and the checks on encrypted bytes in the same package.
The caller handles access, encryption and storage.

## Main files

[Onboarding](onboarding.ts) names the saved changes, assignment and completion worker.
[Survey choices](survey-choices.ts) check page numbers and the options offered to a member.
[Survey](survey.ts) checks personal answers, persona choices and welcome records.
[Ciphertext](ciphertext.ts) checks the base64 format before comparing digests.
[Encrypted fields](encrypted-answer.types.ts) list the byte and digest fields for each reader.

## How it connects

The [event parser](../../../main/src/parse.ts) checks the personal subject and writer.
[Memory text](../../../memory/text/README.md) supplies the common text limits.

## How to run or test it

Use the [package checks](../README.md#how-to-run-or-test-it) from the repository root.

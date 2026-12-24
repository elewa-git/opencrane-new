# Review model access during setup

Review the people and assistants who may use each enabled model before completing setup.

## What it is responsible for

Show one editor per model. Only show a confirmed result that matches the current saved
revision.

## Main files

The [setup panel](provider-setup-access.component.ts) binds the [grant list and completion
details](provider-setup-access.component.html).

## How it connects

The [setup store](../../../../../../../state/models/providers/access/setup/README.md)
follows the selected models. Each [editor](../README.md) reports its own changes and
refusals.

## How to run or test it

Run the [setup tests](provider-setup-access.component.spec.ts) with the [provider
suite](../../README.md#how-to-run-or-test-it).

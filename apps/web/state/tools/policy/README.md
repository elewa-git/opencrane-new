# Tool permission choices

Keep each proposed tool rule with the policy revision an administrator reviewed.

## What it is responsible for

Stage choices while editing and check the saved command after a lost reply. Refuse
incompatible choices for a tool without the required declaration.

## Main files

The [policy store](tool-policy.store.ts) holds the current [edit and save
state](tool-policy.types.ts). The [choices](tool-policy-choices.ts) identify which modes can
be selected and count the saved and edited choices shown in the summary.

The [policy requests](tool-policy-http.ts) give the editor and integration details the same
address for the selected tool server and check the saved reply before confirming a change.

## How it connects

The [policy editor](../../../src/app/features/tools/policy/README.md) displays these
choices. The [access stores](../access/README.md) independently check who can use a
published tool.

## How to run or test it

Run the [policy store tests](tool-policy.store.spec.ts) for outdated revisions, a missing
reply and loss of access.

# Tool messages

Web needs to show an admin what a saved tool would accept before they
decide whether to approve it.

## What it is responsible for

Check the messages used in tool review. Keep the checks separate from
the decision to publish a tool or allow a call.

## Main files

[Definitions](definitions/README.md) checks the saved name, input fields
and extra information a tool supplied.

## How it connects

[Web](../../../apps/web/state/tools/README.md) compares two saved lists.
[Tool policy](../main/src/integrations.ts) describes the lists and their revisions.
Neither the comparison nor the checks call a tool.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools/definitions/test` at the root.

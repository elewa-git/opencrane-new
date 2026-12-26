# Registration examples

Show when a reviewed server can identify the account a member is connecting.

## What it is responsible for

Keep unpublished, unreviewed, paid and writable tools out of the identity check.

## Main files

[Identity tests](identity.test.ts) cover the selected tool, its registered
address and the account returned after verification.
[Server tests](server.test.ts) check the saved address, installation and
review revision for a personal or company account.

## How it connects

Supply a fixed [policy](../../../review/src/choices.ts) so a projection refusal
cannot hide a missing [identity check](../src/identity.ts).
No upstream server or key is needed.

## How to run or test it

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/tools/credentials/registration/test`
from the repository root.

# Website list validators

Keep updates and saved settings distinct.

## What it is responsible for

Check the input to the save operation and the reply from both reads and writes.

## Main files

[Website messages](domains.ts) define the request and response validators.
[Approval](approval.ts) checks private messages for the website setting.
[The private contract](approval.types.ts) limits the operation to one cancellable check.

## How it connects

[Events](../../../../events/egress/README.md) supplies the host list and recorded
fields. [Computers](../../../../computers/destinations/README.md) owns access
checks and writes the change.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).

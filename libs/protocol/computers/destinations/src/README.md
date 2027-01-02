# Website list validators

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Protocol](../../../README.md) › [Messages about computers](../../README.md) › [Website settings](../README.md) › Website list validators

**Controlling which websites assistants may visit**

Submit an edited website list → **Check the update and its reply** → Show the saved settings

Changing the website list involves a request to save and a reply showing what is now stored.
This code checks each one separately, so a proposed edit is kept distinct from a saved
setting. It also checks the private permission messages used for a change.

## What it is responsible for

Check the input to the save operation and the reply from both reads and writes.

## Main files

[Website messages](domains.ts) define the request and response validators.
[Approval](approval.ts) checks private messages for the website setting.
[The private contract](approval.types.ts) limits the operation to one cancellable check.

## How it connects

The website and the administration service use these checks, while the computers service
checks access and writes the change.

[Events](../../../../events/egress/README.md) supplies the host list and recorded
fields. [Computers](../../../../computers/destinations/README.md) owns access
checks and writes the change.

### Business logic

- Replies from both reading and saving are checked.
- A private permission request covers one check, which can be cancelled.

## How to run or test it

Run the [package checks](../README.md#how-to-run-or-test-it).

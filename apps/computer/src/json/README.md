# Computer messages

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Assistant computers](../../README.md) › [Inside an assistant computer](../README.md) › Computer messages

**Getting a reply from an assistant**

A message reaches the computer → **Its text and structure are checked** → The operation checks its own fields

Messages arriving at the computer can be damaged or incomplete. This code checks that the
text can be read and, when a caller needs named fields, that the message has the right basic
structure. The operation using the message must still check the fields it needs.

## What it is responsible for

Reject malformed text and check for a JSON object when a caller needs named
fields. A missing field stays absent. The reader for each operation still
has to check the fields it needs.

## Main files

[Message readers](message.ts) decode text and check objects. After checking a
whole notification, use `notificationFields` for a child object. It checks the
container without reading every field again.
[Message types](message.types.ts) describe what those readers can return.

## How it connects

Readers across the computer call these checks, then examine the particular fields their own
operation needs.

The [Protocol JSON validator](../../../../libs/protocol/json/README.md)
checks nested data without growing the call stack. The caller sets a byte
limit before decoding a request.

### Business logic

- Malformed text is rejected.
- A missing field stays absent, so the operation's reader must decide whether it is needed.
- The caller sets a size limit before decoding a request.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/computer/test/output/json.test.ts
```

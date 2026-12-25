# Computer messages

Read JSON before using a field from an incoming message.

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

The [Protocol JSON validator](../../../../libs/protocol/json/README.md)
checks nested data without growing the call stack. The caller sets a byte
limit before decoding a request.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm test -- apps/computer/test/output/json.test.ts
```

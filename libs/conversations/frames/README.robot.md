# Computer frame contract

## Input and result

Pass one decoded message to `computerFrameSchema` from
`@opencrane/conversations-frames`. It accepts a non-null object other than
an array when `type` is a string. Recognition of the operation and checks
on the remaining fields happen in the receiver.

Use `ComputerFrame` from `@opencrane/conversations-frames/types`. Its only
declared property is `readonly type: string`. Parse the complete object
again with the selected validator before using any other field.

## Report acknowledgements

Use `acknowledgementFrame` when replying to a Computer report. The sequence
identifies the saved report. Check the result fields before treating an
acknowledgement as permission to continue.

## Stop requests

Server sends `stopFrame` with the original turn and conversation ids.
The reason distinguishes a closed conversation from a spending stop.
Only the latter includes the saved stop id.

## Object identity

Return the same object. Copying just the known fields could hide an
unexpected property from a strict check. The test includes a JSON object
with its own `__proto__` property and verifies the receiver sees it.

Run `nice -n 10 npx vitest run --maxWorkers=1 libs/conversations/frames/test/`.

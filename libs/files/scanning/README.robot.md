# File scan contracts

## Accepted verdicts

Import `ScanVerdict` from `@opencrane/files-scanning/types`. Its values
come from [FileScanResult](../../events/files/src/file-event-type.ts).
The [scanner client](../submission/README.robot.md#scanner) accepts only
`clean` and `infected` in an HTTPS reply. It derives `outdated` by
checking the age of the approved list. Recheck access before asking for
the final verdict.

## Rechecking an upload

The same bytes must still match the scan when the access check completes.
If access has changed, discard the reply. Only the conditional append in
[Submission](../submission/README.robot.md#upload-workflow) can record a file.

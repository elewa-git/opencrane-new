# Hosted tool image checks

## Claims and retries

Import `HostedImageEventType` and the three schemas from `@opencrane/events-tools-images`.
`hostedImageScanClaimedSchema` checks the server ID, positive attempt number,
lower-case hexadecimal image digest, registered platform and claimant UUID.
`hostedImageCheckRequestedSchema` accepts attempts from two onwards. Require
a positive registration revision and a non-negative expected sequence.

## Receipts

`hostedImageCheckedSchema` requires all four result keys. Use `HostedImageVerdict`
when distinguishing pass, failure, unavailable and skipped checks. A skipped
check needs at least one failed check in the same result. Vulnerability and
malware checks also carry the database digest and update time when run.
The worker checks the evidence before appending the result. The schema cannot
establish who performed the checks.

## Verification

The [receipt tests](../../../tools/images/contracts/test/receipts.test.ts)
compare the registered schemas with the worker's direct imports.
Run `nice -n 10 npm run check:events` to compare the registry with the catalogue.

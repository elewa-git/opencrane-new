# File scan contracts

## Accepted verdicts

Import `ScanVerdict` from `@opencrane/files-scanning/types`. Its values
come from [FileScanResult](../../events/files/src/file-event-type.ts).
The [scanner client](src/scanner.ts) accepts only
`clean` and `infected` in an HTTPS reply. It derives `outdated` by
checking the age of the approved list. Recheck access before asking for
the final verdict.

## Rechecking an upload

The same bytes must still match the scan when the access check completes.
If access has changed, discard the reply. Only the conditional append in
[Submission](../submission/README.robot.md#upload-workflow) can record a file.

## Scanner

Import `scanFile` from `@opencrane/files-scanning`. Use `ScannerSettings` and
`UploadBinding` from `@opencrane/files-scanning/types` to supply its arguments.
[scanFile(settings, bytes, binding)](src/scanner.ts) needs an HTTPS URL ending
in `/scan/upload`, a CA file, a private key path, an issuer and a silo. Supply
one manifest digest or a file containing one or two approved digests. The
binding identifies the silo and file. See [Server's scanner settings](../../../apps/server/src/files/README.robot.md).

[Server startup](../../../apps/server/src/main.ts) supplies `SCANNER_URL`,
`SCANNER_CA_FILE`, `TOKEN_SIGNING_KEY_FILE` and `TOKEN_ISSUER`.
`SCANNER_APPROVED_MANIFEST_FILE` takes precedence over `SCANNER_MANIFEST_DIGEST`.

[Auth](../../auth/main/README.robot.md#scanner-service-passes) binds the
`server` identity to the `upload` purpose. The verdict must expire within
120 seconds of the check and no later than the signed pass.

The client sends up to 20 MiB after the service accepts the headers. The
attempt has a 60-second limit. The complete JSON reply must fit in 4 KiB.
The HTTPS client checks the strict reply schema before resolving the request.
A malformed reply, unexpected field or invalid value returns the same scanner
outage as a transport failure. The reply body stays private.
The result must match the upload and the approved virus list. Only clean
and infected verdicts are valid in the reply. The scanner client
decides whether the approved list is out of date.

Await `scanFile` to obtain a validation function. After rechecking access,
await that function to get a `ScanVerdict`. Import this type from
`@opencrane/files-scanning/types`. It follows the [recorded scan
results](../../events/files/src/file-event-type.ts). A clean result changes from
`clean` to `outdated` when the list reaches 24 hours old. Malware still gives
`infected`. [Scanner tests](../../../scripts/upload-scanner.test.mjs) exercise
mismatched replies and changes to the approved digests.

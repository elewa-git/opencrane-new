# Hosted capture contract

## Caller and authority

Import `captureHostedStart` from `@opencrane/tools-hosted-capture`. Import
`HostedCaptureTransport` and `HostedRun` from [`@opencrane/tools-hosted-capture/types`](src/hosted-capture.types.ts).
The [test caller](../../../../apps/server/test/tools/catalogue/review/hosted-capture.test.ts)
supplies the observed workload and a transport restricted to
[discovery and listing tools](../../../protocol/tools/requests/src/inventory.types.ts).
No production route opens this connection. The worker grants no access to a tool.

## Ordering and recovery

Read the registration, image checks and saved policy from the same MCP stream.
Require a human registration for this installation and current checks for
the exact image and platform. Use the earliest expiry, including the
[scanner database limit](../../images/contracts/README.md).
Start the 30 second capture deadline before the first read. Each history
read has its own ten second limit.

Use the same `HostedCapture` target for both writes. It holds the silo,
registered server and checked run. The Pod UID and generation distinguish
successive starts of that server. Save the observed start
before requesting any definitions. After a lost start reply, check admission
and replay the saved policy before making a request. Reject a changed writer,
a replaced run or an older generation. Check the Pod after discovery and
check admission again before the conditional catalogue append.

Recover the original catalogue only for the same run and Models worker.
Return the saved schema digest. Keep raw tool replies and workload errors
out of the caller’s error. See the [implementation](src/hosted-capture.ts).

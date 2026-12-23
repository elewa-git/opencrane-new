# Public computer operations

For people, read [README.md](README.md) first.

Server and Ops import from `@opencrane/computers`. The [entry point](src/index.ts)
re-exports named bindings. It has no process, environment settings or client
configuration. Both implementation packages are peers. Neither imports this one.

## Lifecycle

[Lifecycle](../lifecycle/README.robot.md) supplies `lifecycleHandlers`,
`watchComputers`, `suspendComputer`, `resumeComputer`, `computerActivity`,
`history` and `field`. The types `ComputerState`, `ComputerWatchOptions` and
`CredentialSink` come from the same package.

## Desktop traffic

[Viewing](../viewing/README.robot.md) supplies `captureDesktop`,
`desktopStream`, `viewerStream` and `writerStream`.

## Internal control operations

Import `grantWriter`, `renewWriter`, `returnWriter`, `endWriter`, `WriterSlot`
and `writerProxyInstanceId` through the same entry point. The class and process
identifier are the original bindings from Viewing. See the
[control contract](../viewing/README.robot.md#internal-control-operations).

## Tests

The [caller tests](README.md#how-to-run-or-test-it) exercise both groups through
the public package. The [screenshot tests](../../../apps/server/test/screenshots.test.ts)
also require the [Viewing test services](../viewing/README.robot.md#tests).

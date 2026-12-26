# Public computer operations

For people, read [README.md](README.md) first.

Server and Ops import from `@opencrane/computers`. The [entry point](src/index.ts)
re-exports named bindings. It has no process, environment settings or client
configuration. Lifecycle and Viewing are peers. Neither imports this one.
Keep the [destination settings](../destinations/README.robot.md) separate.
Only the Server route and its test can import those operations.

## Lifecycle

[Lifecycle](../lifecycle/README.robot.md) supplies `lifecycleHandlers`,
`watchComputers`, `suspendComputer`, `resumeComputer`, `computerActivity`,
`history` and `field`. The [departure handler](../../../apps/ops/src/departure-cleanup.ts)
also uses [`suspendPersonalComputers`](../lifecycle/README.robot.md#departure).
The types `ComputerState`, `ComputerWatchOptions` and
`CredentialSink` come from the same package.

## Viewing and control types

Use `ViewAccessOptions` for access, `LiveViewOptions` and `DesktopTiming` for
opening the stream, and `StopInput` and `StopExecution` when pausing work.
See [Server inputs](../viewing/README.robot.md#server-inputs) for the fields.

## Desktop traffic

Import the access checks directly from the [Viewing package](../viewing/README.robot.md#access-checks).
The main entry point supplies the operations that handle the desktop stream.

[Viewing](../viewing/README.robot.md) supplies `captureDesktop`,
`desktopStream`, `viewerStream` and `writerStream`.

## Internal control operations

Import `grantWriter`, `renewWriter`, `returnWriter`, `endWriter`, `WriterSlot`
and `writerProxyInstanceId` through the same entry point. The class and process
identifier are the original bindings from Viewing. See the
[control contract](../viewing/README.robot.md#internal-control-operations).

## Tests

The [caller tests](README.md#how-to-run-or-test-it) exercise both groups through
the public package. The [screenshot tests](../../../apps/server/test/computers/desktop/screenshots.test.ts)
also require the [Viewing test services](../viewing/README.robot.md#tests).

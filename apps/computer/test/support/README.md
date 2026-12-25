# Computer test helpers

Drive an assistant session or check a tool inside a running computer. Each
suite chooses the inputs and decides which outcomes to expect.

## What it is responsible for

Keep request setup, process probes and simulated executor output outside
the production image. Exercise the real turn parser and Web client.

## Main files
- [Bridge fixtures](bridge/README.md) attach a real Computer channel to a local test server.
- [Session examples](../../../../tests/fixtures/computer/src/examples/session-examples.ts) identify the Codex requests expected by the bridge.
- [Bridge socket](bridge-socket.ts) waits for a reply before an assertion reads earlier messages.
- [Bridge messages](../../../../tests/fixtures/computer/src/examples/bridge-examples.ts) name requests and replies.
- [Report checks](bridge-examples.ts) validate sequences, execution modes and stop receipts.
- [Socket closure](socket-close.ts) waits for the listener before a test releases its resources.
- [HTTP requests](http.ts) wait for a continue response before sending a delayed body.

- [Sessions](sessions/README.md) prepare a turn and simulate workspace output.
- [Web](web/README.md) supplies local sites and a bounded exchange folder.
- [Probes](probes/README.md) exercise the installed document tools and executor.

## How it connects

The [Computer tests](../README.md) use the helpers to exercise the
[production code](../../src/README.md). Recorded Codex messages belong in
[fixtures](../fixtures/README.md).

## How to run or test it

Run the [session checks](sessions/README.md#how-to-run-or-test-it) from the
repository root. The Web and native probes need Docker.

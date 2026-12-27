# Desktop connections

[OpenCrane](../../../../../README.md) › [Applications](../../../../README.md) › [Server](../../../README.md) › [Server entry points and requests](../../README.md) › [Computers](../README.md) › Desktop connections

**Connecting to an assistant's desktop**

Confirm chat access → **Open the desktop stream** → See live pictures

Once a member is allowed to watch an assistant, the server needs a safe route to its
desktop. This part connects to the computer and passes back a stream of pictures, while
desktop passwords stay inside the computer.

## What it is responsible for

Open the stream only when the running Pod matches the saved computer. Close the
command when the viewer leaves. For a pause request, bound the time and size of
the reply and keep the command's private error output out of the chat.

## Main files

- [desktop.ts](desktop.ts) checks the Pod identity and opens the desktop stream.
- [stop-executor.ts](stop-executor.ts) asks the supervisor to stop the selected work.

## How it connects

The viewing handlers use the stream for the browser, and the chat connection passes on
replies to pause requests for checking.

[Viewing](../../../../../libs/computers/viewing/README.md) checks chat access before
Server opens a stream. The [chat bridge](../../chat/bridge/bridge-control.ts) passes
the supervisor's reply to [Pausing](../../../../../libs/computers/control/pausing/README.md)
for verification before it records a pause.

### Business logic

- The running computer must match the saved one before a stream opens.
- The connection closes when the viewer leaves.
- Pause replies have time and size limits, and private error output stays out of the chat.

## How to run or test it

Run the command fixtures from the repository root. They use a local stand-in for
`kubectl` and do not need a cluster.

```sh
nice -n 10 npx vitest run apps/server/test/computers/desktop/{desktop-connection,executor-stop}.test.ts
```

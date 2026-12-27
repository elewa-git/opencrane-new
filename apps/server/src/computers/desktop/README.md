# Desktop connections

Server reaches an assistant's computer through Kubernetes. Desktop passwords stay
inside the computer. The browser receives a stream of pictures.

## What it is responsible for

Open the stream only when the running Pod matches the saved computer. Close the
command when the viewer leaves. For a pause request, bound the time and size of
the reply and keep the command's private error output out of the chat.

## Main files

- [desktop.ts](desktop.ts) checks the Pod identity and opens the desktop stream.
- [stop-executor.ts](stop-executor.ts) asks the supervisor to stop the selected work.

## How it connects

[Viewing](../../../../../libs/computers/viewing/README.md) checks chat access before
Server opens a stream. The [chat bridge](../../chat/bridge/bridge-control.ts) passes
the supervisor's reply to [Pausing](../../../../../libs/computers/control/pausing/README.md)
for verification before it records a pause.

## How to run or test it

Run the command fixtures from the repository root. They use a local stand-in for
`kubectl` and do not need a cluster.

```sh
nice -n 10 npx vitest run apps/server/test/computers/desktop/{desktop-connection,executor-stop}.test.ts
```

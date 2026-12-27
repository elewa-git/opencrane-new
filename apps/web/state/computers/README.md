# Computer state

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website state](../README.md) › Computer state

**Watching an assistant's desktop**

Open the assistant's computer → **Confirm permission to watch** → Show the desktop until it expires

A person may want to watch what an assistant is doing on its computer. They may see it only
while the server confirms that they can read the related conversation. This part tracks that
permission and its expiry time.

## What it is responsible for

Keep access notices separate from desktop images. Let the viewer stop
showing a picture even when the network can no longer deliver a notice.

## Main files

[Live view](live-view/README.md) checks the admission reply and each permission
notice. It owns the socket, the timer and the current display.

## How it connects

The viewing service checks access, the server sends a time limit, and the website shows the
desktop while permission lasts.

[The viewing service](../../../../libs/computers/viewing/README.md) checks
access. [Server](../../../server/src/computers/README.md) sends a time limit
over the socket. [The Web feature](../../src/app/features/computers/README.md)
shows the desktop while permission lasts.

### Business logic

```mermaid
flowchart TD
  decision{"Is viewing permission current?"} -->|Yes| yesPath["The desktop is shown"]
  decision -->|No| noPath["The picture is hidden"]
```

- Permission is short-lived, so the picture depends on it being current.

## How to run or test it

Run the [lease checks](live-view/README.md#how-to-run-or-test-it) from
the repository root.

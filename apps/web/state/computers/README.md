# Computer state

Web may display a computer only while Server confirms the person can
read its conversation. A short lease says when that permission expires.

## What it is responsible for

Keep access notices separate from desktop images. Let the viewer stop
showing a picture even when the network can no longer deliver a notice.

## Main files

[Live view](live-view/README.md) checks the admission reply and each permission
notice. It owns the socket, the timer and the current display.

## How it connects

[The viewing service](../../../../libs/computers/viewing/README.md) checks
access. [Server](../../../server/src/computers/README.md) sends a time limit
over the socket. [The Web feature](../../src/app/features/computers/README.md)
shows the desktop while permission lasts.

## How to run or test it

Run the [lease checks](live-view/README.md#how-to-run-or-test-it) from
the repository root.

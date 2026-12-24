# Viewing tickets and notices

Import `@opencrane/protocol-computers-viewing` to check notices and
admission replies. Read `viewLeaseMs` and `ViewLeaseStatus` from
`@opencrane/protocol-computers-viewing/values`. Import `LeaseNotice` and
`LiveViewAdmission` from `@opencrane/protocol-computers-viewing/types`.

## Desktop viewing

The [admission reply](src/live-view.ts) has a non-empty ticket and session id.
The browser sends the ticket only when opening the viewing socket.
A pause notice contains only `lease: 'paused'`. A valid notice has `lease: 'valid'`
and two safe integer times, `at` and `until`. Both refer to Server's clock.
The [lease checks](test/live-view.test.ts) require a non-negative start and
one to 1,500 ms remaining. Extra fields invalidate either kind of notice.

## Timing

[Viewing](../../../computers/viewing/README.robot.md#viewing-lease) measures
the time remaining from the start of the successful access check. A slow
check cannot postpone expiry. The [Web channel](../../../../apps/web/state/computers/live-view/lease-channel.ts)
checks the notice before calculating a local deadline. Keep the socket
ticket out of error reports. Only a new successful admission lets the
[store](../../../../apps/web/state/computers/live-view/live-view.store.ts)
start a new connection.

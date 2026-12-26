# Computer viewing fixtures

Exercise live desktop access from a signed-in request through the permission
check to the bytes sent by the Computer.

## What it is responsible for

Give tests a local Server with member, assistant and Computer events. Prepare
a personal chat, a team chat or a shared child chat. Hold selected access
checks open while a test changes who can see the desktop.

## Main files

The [viewing session](view-fixture.ts) starts the event store, permission
service and Server. [Request examples](view-requests.ts) issue member cookies
and prepare team and shared chats. The [permission proxy](view-read-permission.ts)
delays responses from OpenFGA. The [desktop viewer](rfb-viewer.ts) decodes
the picture. [Viewer messages](viewer-messages.ts) distinguish desktop bytes
from the permission notices that tell the browser when to hide the picture.

## How it connects

The fixture uses NATS, PostgreSQL and OpenFGA. Each test provides its desktop
connection and closes its session. [Reader tests](../../computers/viewing/live-view-reader.test.ts)
exercise changes in chat access. The [cluster checks](../../computers/viewing/pods/live-view-k3d.test.ts)
connect to a real [Computer](../../../../../apps/computer/README.md).

## How to run or test it

Run the local reader checks with Docker, NATS and the test database available.

```sh
nice -n 10 npm test -- apps/server/test/computers/viewing/live-view-reader.test.ts
```

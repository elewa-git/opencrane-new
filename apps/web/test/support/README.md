# Website test helpers

[OpenCrane](../../../../README.md) › [Applications](../../../README.md) › [Web](../../README.md) › [Website and browser tests](../README.md) › Website test helpers

**Checking the website**

Mount a real screen → **Control its replies and timing** → Check what the person sees

A page has to make sense while someone is waiting as well as after a reply arrives. These
helpers let a test hold a reply, move a timer or simulate browser behaviour without starting
Server. When a test using them fails, the screen or its store may have handled that moment
incorrectly.

## What it is responsible for

Keep fixtures with the feature they exercise. Shared browser helpers here can mount
a component, control a timer or supply a reply without starting Server.

## Main files

- [Account and page fixtures](shell/README.md) supply a signed-in member and page responses.
- [Onboarding](onboarding/README.md) covers completed survey steps and a first conversation.
- [Conversation fixtures](conversations/README.md) check read positions, messages and uploads.
  Choose [colleague chat](conversations/direct/README.md) for conversations between people or
  [workspace](conversations/workspace/README.md) for assistant sessions.
- [Models](models/README.md) covers connection setup and consent for priced tests.
- [Tools](tools/README.md) covers installation, publication and personal access.

## How it connects

Component and store tests import each helper directly and use its controlled replies with
the website's real stores.

Import each helper directly. [Host elements](fixture-element.ts) and
[dialogs](dialog-fixture.ts) provide browser checks shared across features.
[Delayed responses](deferred-reply.ts) and [controlled timers](controlled-timeout.ts)
let tests choose when work finishes. The [Web app](../../README.md) owns its real stores.

## How to run or test it

Run the component and store tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false
```

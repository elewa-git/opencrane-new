# Website test helpers

Use a real Angular screen with controlled requests, replies and browser behaviour.
A scenario can check the page while someone is waiting and again after a reply arrives.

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

Import each helper directly. [Host elements](fixture-element.ts) and
[dialogs](dialog-fixture.ts) provide browser checks shared across features.
[Delayed responses](deferred-reply.ts) and [controlled timers](controlled-timeout.ts)
let tests choose when work finishes. The [Web app](../../README.md) owns its real stores.

## How to run or test it

Run the component and store tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false
```

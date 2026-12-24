# Website test helpers

These helpers give Angular tests a workspace or dialog with a known starting
state and let the test choose when a reply arrives.

## What it is responsible for

Mount the component with controlled network responses and timers. This lets
a scenario check what someone sees while waiting and again after the response
arrives.

## Main files

- [Page replies](shell/app-reply.types.ts) describe account and organisation data, refusals
  and the incomplete success used to check an access warning. The [page tests](../../src/app/app.component.spec.ts)
  give the web settings, pending add-ons and tools their own replies.
- [fixture-element.ts](fixture-element.ts) checks the host element and renders pending changes.
- [workspace-capture.ts](conversations/workspace/workspace-capture.ts) records requests and feeds saved rows
  to workspace tests. Each suite installs its own dialog and browser cleanup.
- [workspace-command.validator.ts](conversations/workspace/workspace-command.validator.ts) checks each command
  against its route before a test sends back a receipt. The [fixture types](conversations/workspace/workspace-capture.types.ts)
  keep those checked commands available for later assertions and give test replies
  their types from Protocol.
- [workspace-fixture.ts](conversations/workspace/workspace-fixture.ts) opens a workspace with test HTTP and socket
  connections. Its empty approvals page lets a scenario start with no pending decisions.
- [welcome-workspace.ts](onboarding/welcome-workspace.ts) checks submitted sessions and messages
  before simulating plan changes, a refused offer or a lost connection.
- [conversation-change.ts](conversations/conversation-change.ts) checks archive and read commands and their status.
- [workspace-message.ts](conversations/workspace-message.ts) checks outgoing messages and supplies saved message and file receipts.
- [Tool registration replies](tools/tool-installation.types.ts) cover both remote addresses and packages.
  [Publication replies](tools/tool-publication.types.ts) let tests delay a status or omit evidence.
- [Personal tool commands](tools/personal-tool-commands.ts) check assistant choices and revocations
  against the [replies](tools/personal-tool-replies.types.ts) used by the account screens.
- [provider-paid-check.ts](models/provider-paid-check.ts) checks cancellation during a priced test.
- [provider-command.types.ts](models/provider-command.types.ts) checks provider requests in browser tests.
- [model-controls.ts](models/model-controls.ts) finds provider and model actions by their visible labels.
- [Direct chat requests](conversations/direct/direct-chat-http.ts) use [command checks](conversations/direct/direct-chat-command.validator.ts)
  for submitted fields and socket subscriptions. The [test types](conversations/direct/direct-chat-http.types.ts) keep partial replies
  available for failure cases.
- [Direct chat fixture](conversations/direct/direct-chat-fixture.ts) gives each test its own requests, saved
  conversations and sockets. Each suite clears the tab and resets Angular after each case.
- [direct-chat-controls.ts](conversations/direct/direct-chat-controls.ts) handles typing and selecting colleagues.
- [dialog-fixture.ts](dialog-fixture.ts) sets up a dialog and checks that later tests can replace its methods.
- [deferred-reply.ts](deferred-reply.ts) and [controlled-timeout.ts](controlled-timeout.ts) control timing.

## How it connects

The [website tests](../README.md) and the specs beside
[chat](../../src/app/features/conversations/workspace/README.md) choose the scenario and the assertions.
Only the tests replace the browser's network calls.

## How to run or test it

From the repository root, run

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='src/app/features/conversations/workspace/**/*.spec.ts'
```

# Workspace entry

Check where a member can continue when they open a workspace address.

## What it is responsible for

Wait for the saved welcome step before showing a workspace. Keep a direct
conversation available to someone who is waiting for a model. Cancel the
request on navigation so a delayed reply cannot redirect a different page.

## Main files

[AppPageStore](app-page.store.ts) holds the entry check and the destinations
available on this page. [Workspace addresses](workspace-addresses.ts) keep links
to the assistant, colleague chats and saved lists consistent.
[WorkspaceEntry](workspace-entry.types.ts) names the
waiting, retry and open states. The [store tests](app-page.store.spec.ts) cover
retries, refused requests and navigation during a check.

## How it connects

[The page](../../../src/app/navigation/app-page.component.ts) reads the signals.
[Onboarding](../../onboarding/README.md#entry-after-sign-in) reads the saved
progress through the member's browser session. Each destination still checks
its own permissions.

## How to run or test it

Run the workspace tests from the repository root.

```sh
nice -n 10 npm run test -w apps/web -- --watch=false --include='../state/navigation/workspace/*.spec.ts'
```

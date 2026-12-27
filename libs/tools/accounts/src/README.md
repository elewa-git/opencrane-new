# Tool accounts

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Tools and accounts](../../README.md) › [Tool accounts](../README.md) › Source

**Using connected services in chat**

Member sends a message → **Check each account and renew if due** → Check permission for remaining tools

One expired sign-in should not take away every other tool a member uses. Before a chat turn,
this code checks each selected service in order and lists those still available. Related
code saves keys, handles sign-in, lists profiles and cleans up old credentials.

## What it is responsible for

Try each selected server in order. If renewal fails, omit that server from this
turn's list and report the failure without sending the old token.
For company accounts, check that the verified profile still has its saved credential.

## Main files

- [Account operations](options.types.ts) describe which store methods the two cleanup jobs need.
- [Cleanup](connection-cleanup.ts) checks saved changes before removing an old key.
- [Scheduled scans](connection-scan.ts) check one page of private copies at a time.
- [Profile checks](connection-reconciliation.ts) protect credentials that might still be in use.
- [Personal key entry](../../credentials/personal/README.md) checks access and identity before saving a member’s key.
- [OAuth](oauth/README.md) checks sign-in replies and records sign-in settings changes.
- [Personal history](../../credentials/history/README.md) identifies the saved profile
  and choice for readers and renewals.
- [Member profiles](connection-profile-read.ts) show the owner’s current profile status.
- [Admin reads](admin-profile.ts) check the current administrator after the
  [internal lookup](connection-profile-admin-read.ts), even if the profile is missing.
  [Profile checks](../../credentials/profiles/README.md) identify the saved account for both readers.
- [Profile changes](connection-change-read.ts) and [selections](connection-selection-change-read.ts)
  confirm the original request without repeating it.
- [Admin blocks](connection-admin-disable-change-read.ts) confirm the original admin action.
- [Profile lists](profile-list.ts) use the
  [profile checkpoint](../../../projections/connections/profiles/src/checkpoint.ts)
  to check that the index includes the latest creations. [Pagination](../../../projections/pagination/README.md)
  checks the saved position. The reader looks up the current status of each
  profile before returning the page.
  The key settings route uses the same history to show which account the member chose.
- [Sign-in availability](personal-connection-setup.ts) checks which method to offer.
  It copies the lock and configuration checks without forwarding the credential store.
  For renewal it keeps the original event clock and binds the methods that
  read streams, check positions and save changes.
- [Chat notices](personal-connection-needs.ts) check which services the member can use.
  [The sign-in hint](personal-connection-hint.ts) checks the settings for one eligible service.
- [Account options](options.types.ts) separate key submission and OAuth sign-in from
  the checks that tell a member which forms are available.
- [prepare-oauth-tool-servers.ts](prepare-oauth-tool-servers.ts) builds the remaining list.
- [Company accounts](company/README.md) records admin choices and checks the stored credential.
- [Private storage](release/README.md) keeps sign-in settings and tokens out of replies.

## How it connects

The chat bridge calls the renewal code through Tools before its permission checks, while the
Ops worker starts cleanup and scans when private storage is configured.

The [server](../../../../apps/server/src/main.ts) supplies the
[renewal operation](oauth/oauth-refresh-runtime.ts).
The [chat bridge](../../../../apps/server/src/chat/turns/bridge-conversation.ts) calls
it through Tools before checking the remaining tools. Renewing a sign-in
does not grant permission to use a tool.
The [Ops worker](../../../../apps/ops/src/worker.ts) starts
[cleanup and scans](../README.robot.md#automatic-connection-cleanup) when private storage is configured.

### Business logic

- If a renewal fails, the old token is not sent.
- Renewing a sign-in gives no permission to use a tool.
- Cleanup checks saved changes first and protects credentials that might still be in use.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/conversations/turns/tools/bridge-turn-tools.test.ts`
from the repository root. See [renewal behaviour](../README.robot.md#personal-renewal).

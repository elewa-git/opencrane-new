# Tool accounts

Keep other tools available when a member needs to reconnect one account.

## What it is responsible for

Try each selected server in order. If renewal fails, omit that server from this
turn's list and report the failure without sending the old token.
For company accounts, check that the verified profile still has its saved credential.

## Main files

- [Personal key entry](personal/README.md) checks access and identity before saving a member’s key.
- [OAuth](oauth/README.md) supplies the callback path and records sign-in settings changes.
- [Member profiles](connection-profile-read.ts) show the owner’s current profile status.
- [Admin reads](connection-profile-admin-read.ts) omit personal account labels.
- [Profile changes](connection-change-read.ts) and [selections](connection-selection-change-read.ts)
  confirm the original request without repeating it.
- [Admin blocks](connection-admin-disable-change-read.ts) confirm the original admin action.
- [profile-list.ts](profile-list.ts) checks each personal profile before listing it.
- [personal-connection-setup.ts](personal-connection-setup.ts) checks which sign-in method to offer.
- [options.ts](options.ts) describes the account services Server can supply.
- [prepare-oauth-tool-servers.ts](prepare-oauth-tool-servers.ts) builds the remaining list.
- [Company profile reader](company/README.md) checks a verified account against its stored credential.
- [Sign-in file reader](release/README.md) reads the current settings for one server.

## How it connects

The [server](../../../../apps/server/src/main.ts) supplies the
[renewal operation](../../../models/main/src/oauth-refresh-runtime.ts).
The [chat bridge](../../../../apps/server/src/chat/bridge-conversation.ts) calls
it through Tools before checking the remaining tools. Renewing a sign-in
does not grant permission to use a tool.

## How to run or test it

Run `nice -n 10 npx vitest run apps/server/test/bridge-turn-tools.test.ts`
from the repository root. See [renewal behaviour](../README.robot.md#personal-renewal).

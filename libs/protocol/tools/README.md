# Tool messages

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Protocol](../README.md) › Tool messages

**Adding a tool for a team**

Register a tool server → **Review what tools accept** → Decide on approval

Before approving a tool server, an admin needs to see what each of its tools would accept.
These packages check the messages behind registration, review and later calls. An unreadable
reply can then be caught before someone relies on it.

## What it is responsible for

Check the messages used in registration and review. Keep the checks separate from
the decision to publish a tool or allow a call.

## Main files

[Add-ons](addons/README.md) checks a member’s request and the administrator’s decision.
[Access](access/README.md) checks who may use a server and whether the
list is current enough to confirm its first publication.
[Approval cards](approvals/README.md) show the review and the choices a member can make.
[Permissions](permissions/README.md) checks personal choices and the resulting list in settings.
[Policy](policy/README.md) checks tool rules, suggestions and the reply after saving.
[Personal tool connections](personal/README.md) checks personal tool profiles, consent and key choices.
[Requests](requests/README.md) checks the fields and thread of an actual call.

[Publication](publication/README.md) checks the gateway’s receipt against the review.
[Register](register/README.md) checks the servers returned to an administrator.
[Hosted images](hosted/README.md) checks the admission status of a hosted tool image.
[Installation](installation/README.md) checks registry searches, results,
registration receipts and the first list of tools.
[Server facts](facts/README.md) checks server installation, account, granted access and availability data.
[Definitions](definitions/README.md) checks the saved name, input fields
and extra information a tool supplied.
[Call status](call-status/README.md) checks saved attempts and the retry result
a participant may see after a lost reply.

## How it connects

Server checks each registry search here before asking the public registry, and Web uses the
checked replies to compare two saved lists.

[Server](../../../apps/server/src/integrations/registry-search.ts) checks
each search before asking the public registry.
[Web](../../../apps/web/state/tools/README.md) compares two saved lists.
[Tool policy](policy/README.md) describes the lists and their revisions.
[Tools](../../tools/approvals/src/original-call-status.ts) reads the saved attempts.
Neither the comparison nor the checks call a tool.

### Business logic

- Checking a message is separate from deciding to publish a tool or allow a call.
- The access list must be current enough before it can confirm a server's first publication.
- Comparing lists or checking messages never calls a tool.

## How to run or test it

Run `nice -n 10 npx vitest run libs/protocol/tools` at the root.

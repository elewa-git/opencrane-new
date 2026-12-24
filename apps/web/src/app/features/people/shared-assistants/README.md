# Shared assistants for a group

An administrator can create a shared assistant for a local group or one
managed by the company sign-in service. The owner group and the paying
group can be different.

## What it is responsible for

- Review the name, paying group and selected model and tool permissions.
- Show the current list of assistants and whether each is busy.
- Keep both the assistant ID and the command ID when the reply is uncertain.
- Explain that using an assistant through a group does not grant desktop access.

## Main files

- [Administration screen](shared-assistant-admin.component.ts) displays choices and manages focus.
- [Administration store](../../../../../state/people/shared-assistants/shared-assistant-admin.store.ts) checks choices and follows each request.
- [Form](shared-assistant-admin.component.html) shows the draft and the final review.
- [Styles](shared-assistant-admin.component.css) keep the form and review together.

## How it connects

[Group details](../groups/README.md) supplies the group ID. The
[group requests](../../../../../state/people/groups/requests/groups-api.ts) read the group and
available payers. [Server](../../../../../../server/README.md) records the
[assistant](../../../../../../../libs/agents/shared/README.md).
Members open a private session through [Chat](../../conversations/workspace/README.md).

## How to run or test it

The [store tests](../../../../../state/people/shared-assistants/shared-assistant-admin.store.spec.ts) check separate drafts, grants and cancellation.
The [screen tests](shared-assistant-admin.component.spec.ts) cover review,
denied access and a lost reply. Run them from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/shared-assistant-admin.component.spec.ts'
```

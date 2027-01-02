# Shared assistants for a group

[OpenCrane](../../../../../../../README.md) › [Applications](../../../../../../README.md) › [Web](../../../../../README.md) › [Website startup and styles](../../../../README.md) › [Website pages](../../../README.md) › [Website features](../../README.md) › [People and groups](../README.md) › Shared assistants for a group

**Giving a group a shared assistant**

Open the group's details → **Choose the assistant's payer and permissions** → Members open private sessions in Chat

A team may want one assistant that all its members can use. Here an administrator names it,
chooses which group pays and selects its models and tools. The page also lists existing
assistants and shows whether each is busy.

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

Group details supplies the owner group, and members later use the assistant through Chat.

[Group details](../groups/README.md) supplies the group ID. The
[group requests](../../../../../state/people/groups/requests/groups-api.ts) read the group and
available payers. [Server](../../../../../../server/README.md) records the
[assistant](../../../../../../../libs/agents/shared/README.md).
Members open a private session through [Chat](../../conversations/workspace/README.md).

### Business logic

- The owner group can be local or managed by the company sign-in service, and a different
  group can pay.
- When a reply is uncertain, the page keeps the original references so the same request can
  be checked.

## How to run or test it

The [store tests](../../../../../state/people/shared-assistants/shared-assistant-admin.store.spec.ts) check separate drafts, grants and cancellation.
The [screen tests](shared-assistant-admin.component.spec.ts) cover review,
denied access and a lost reply. Run them from the repository root.

```sh
nice -n 10 npm test -w apps/web -- --watch=false --include='**/shared-assistant-admin.component.spec.ts'
```

# Change history contracts

Read the [package guide](README.md) first. Import the checks directly from
`@opencrane/protocol-record-history`. Import `AuditFilter`, `AuditDetailFilter`,
`AuditRow` and `AuditRecord` as types from `@opencrane/protocol-record-history/types`.
The checks accept only public fields.
[Server](../../../../apps/server/src/audit/routes.ts) owns access to
`GET /api/org/history`, its `/:auditId` detail route and
`GET /api/conversations/:conversationId/history`.

## Search and evidence

[Audit actors](src/audit.ts) identify people, agents, the system or an
unverified source. A person needs an ID. Unverified actors cannot carry
one. The [history tests](test/audit-actor.test.ts) cover all four kinds.

`auditFilterSchema.family` accepts `members`, `tools`, `spending`, `memory` or
`routines`. It is separate from the existing single-prefix `type` filter.

When present, `requestId` in a filter or a result row uses the same
[request check](../../../events/fields/README.robot.md#request-references) as saved records.

History uses `auditFilterSchema`, `auditDetailFilterSchema`,
`auditResponseSchema` and `auditDetailSchema` to check request, permit, conversation and turn
IDs, event time, safe actor, command digest, separate decision and observed
outcome, integer cents and fixed readable reasons. Strict metadata schemas
reject private payload fields. Organisation filters include UTC bounds, event
family, actor id, outcome and event/request/permit reference. The list defaults
to 20 entries and the detail defaults to 20 records; both stop at 50.
The Angular history views use this same contract. The browser receives
only these public fields. See the [HTTP contract](../../../../apps/server/README.robot.md#permission-scoped-audit-p3-19).

## Publication links

Publication records may carry `parentConversationId`, `childConversationId`,
`publicationKind`, `resultEventId` and `taskHref`. The server removes each chat id
unless the current reader may read that chat. Only a parent reader gets `taskHref`.
The event id is the saved parent entry. There is no asset count or file link because
the publication event has no file receipt. A missing result reference remains absent.

## Nightly maintenance

Organisation audit replies accept validated nightly memory action, personal scope kind,
random reference and optional root allowance metadata. Only the personal owner receives the
scope and member ids and a link to the existing maintenance status read. A prepared
record does not mean a run completed. The 100-cent allowance has its own field,
separate from the charge.

## Control history

`requester_only` and `control_conflict` have fixed human-readable refusal descriptions
in auditReasons. Refusal records use the existing actor, time and event reference fields.

Audit records may include computer id, generation, takeover/lease references,
reviewed requester event and affected-turn count. These are references, never
bearer credentials. Private affected-turn lists are not part of organisation history.

## Role and ownership audit detail

Audit operations also include `role_change`, `transfer_intent`, `appointment`,
`ownership_confirmation` and `step_down`. Optional previousRole, newRole and appointmentId
carry only event-proved facts. The detail-only `progress` object has `readModel` and `iam`
(current/applying) plus a fresh UTC `checkedAt`. It reports receipt processing, not the
person's current role, permission to act, or proof that a later change did not supersede it.

Removal uses the existing optional `memberId`, fixed `reason` and `progress` fields with
`operation: remove`. No new field name is introduced. Both current receipts prove only
that this exact removal reached the members table and permission service. They do not
prove departure cleanup finished; cleanup state is absent from this contract.

## Saved resolution history

Audit records accept optional `savedOutcome: settled | released`. The existing
`amountCents` is the resolution's chosen integer euro-cent amount, including zero.
The existing actor, event, time, position and command digest identify that saved
choice. `status: recorded` does not imply an external result or a released hold.
Budget settlement and gateway observations keep their own records and meanings.
Older replies without `savedOutcome` remain valid. The strict schema accepts no
evidence references, usage, private text or credentials.

## Current accounting beside saved resolution history

Use `AccountingCheck` from `@opencrane/protocol-record-history` to report
how far the projection has progressed. `CallEvidence` from
[spending](../../models/spending/src/spending.types.ts) describes the
charge itself. Both API replies keep those four states in the same order.

Audit detail records also accept optional strict `currentAccounting`. A `current`
result includes UTC `checkedAt`, non-negative safe integer `sequence` and `generation`,
`state: held | settled | unknown | not_dispatched`, integer euro `heldCents` and
nullable `settledCents`. Null means no recorded settlement, never zero.
An `applying` result includes the check time and optional position/generation, without
money. An `unavailable` result includes only status and check time. No result claims
that the saved resolution caused current accounting or that execution finished.
The saved resolution fields remain separate. Older replies can omit this field.

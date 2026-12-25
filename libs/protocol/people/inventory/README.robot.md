# Access and departure contracts

Import the runtime checks from `@opencrane/protocol-people-inventory`.
Import `MemberAccessRow`, `ToolExplanation` and `ToolAccessExplanation` from
`@opencrane/protocol-people-inventory/types`. The review builder and reply checks
share the statuses and `maximumToolExplanations` in
[review values](src/review-values.ts) through `@opencrane/protocol-people-inventory/review`.
The [implementation](src/member-inventory.ts) checks fields after the server
decides what a caller may read. A valid reply does not authorise a change.

## Access and departure

`memberAccessSchema` and `memberDepartureSchema` check recorded access and versioned
departure reviews. They keep recorded grant sources separate from checked
person/assistant permissions and unavailable use readiness. Departure revisions bind
the actual checked inputs. Missing permission evidence makes the review incomplete.
`permissions.remove` is a boolean. The server enables it only for a complete
review of an active non-owner. The removal route still checks the review again.

Departure routines and personal connections carry `absent_on_version` only after
a complete check. Known unsupported records carry `unsupported_history`. Missing,
changed or over-limit inventory inputs carry `unavailable`, with removal disabled.
The member inventory integration tests check overflow and the shared reply schema.

## Tool explanations

`ToolSection` identifies unavailable policy, list limits and current availability.
These fields can be missing even after a grant is confirmed.
The Web tool editor and member page use the same values as Server.
`ToolAccessReason` names the checks the current Server can explain.
The reply schema still accepts other reason strings. Web displays a general
message for a reason introduced by a newer Server.

`toolAccessExplanationSchema` checks the safe explanation reply. MCP member access
rows can carry up to 50 `toolExplanations` and a nullable `toolExplanationTotal`.
A null total means the full count could not be checked. [Grant sources](../../../events/grants/src/recipients.ts)
distinguish `direct`, `group` and `assistant`. Profile history absence and IAM failure remain separate fields.
Publication and availability stay unavailable until the missing checks are built.
See the [API contract](../../../../docs/api/members.md#tool-access-explanations).

The tool access route accepts either a full permitted explanation or a strict
missing-grant reply. The latter contains request ids, check time, permission results,
permission reasons, `complete: false` and `availability: unavailable`. It contains
no policy, catalogue, account, source or review-revision fields. Refused and failed
reads use the route's ordinary status replies. Member inventory rows retain their
admin-only tool explanation shape.

## Verification

[Contract tests](test/member-inventory.test.ts) check the two explanation
replies, the fifty-tool limit and the removal fields.
[Server tests](../../../../apps/server/test/people/inventory/member-inventory.test.ts)
check the live permissions and the saved grant history.

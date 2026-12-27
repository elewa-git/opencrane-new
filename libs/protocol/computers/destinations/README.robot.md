# Website settings contract

## Update

Import [`egressDomainsCommandSchema`](src/domains.ts) from
`@opencrane/protocol-computers-destinations`. The strict request contains
`commandId`, non-negative integer `expectedSequence` and `domains`. The client
cannot supply `changedBy`. [Admin](../../../admin/permissions/src/egress/domains.ts)
uses the caller's authenticated member id.

## Reply

`egressDomainsStateSchema` returns `domains` and the current non-negative
integer `sequence`. The list has the [same host check](../../../events/egress/src/egress-domains.ts)
as the saved record. The maximum is 100 entries. An empty list is valid.

## Private website permission

Use `@opencrane/protocol-computers-destinations/approval` and `/approval.types`
on the checked path. Bind one fresh UUID to the silo, authenticated member,
website operation and SHA-256 digest of the command id, expected sequence
and ordered, validated names. Carry no session, website list or access token.
A positive reply includes the exact member and ownership stream positions.
The writer must compare both with its own saved membership and keep the original
deadline through the append. A refusal cannot carry positions. Reject extra
fields and answers to another request.

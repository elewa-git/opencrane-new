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

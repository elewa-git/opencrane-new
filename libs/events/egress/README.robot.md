# Outbound connection contracts

## Exact destination

Use [`@opencrane/events-egress`](src/egress.ts) for the command, rule and saved
destination. Use `egressDestinationAllowed` and `egressDestinationRevoked` to
distinguish the two changes to that rule in audit history. Import [`EgressRule`](src/egress.types.ts) from
`@opencrane/events-egress/types`. A command may omit the port. The default is 443. Replay requires
the stored port between 1 and 65,535 and the normalised host. The saved subject
must identify the grant. A human principal must match `changedBy`.

## Remote HTTPS failures

Import `RemoteRefusal` from `@opencrane/events-egress` for runtime values and
`@opencrane/events-egress/types` for the corresponding type. [Isolation](../../isolation/main/README.md)
distinguishes discovery challenges from denied access. Older catalogues can
record `connection_required` for either outcome. The refusal contains no
URL, account information or content returned by the site.

## Organisation websites

[`@opencrane/events-egress/domains`](src/egress-domains.ts) checks up to 100 public
hostnames. The `egress.domains_set` event records the list, expected sequence
and person who changed it on `egress-policy-<silo>`. During replay,
`validDomainPolicyEvent` checks that stream and requires a human principal
whose ID matches `changedBy`. An empty list removes the organisation
restriction. Other access checks still apply.
[Protocol](../../protocol/computers/destinations/README.robot.md) checks the
administrator's update and the public reply.

## Connection observations

[`@opencrane/events-egress/observations`](src/egress-observation.ts) accepts
the earlier observation format for replay. A current receipt must identify the
same permit and request. The close time cannot precede registration or connection.
If a connection never opened, both byte counts must be zero.
The current event must use the stable observation id and match the
[Models writer](../envelope/README.robot.md#metadata) by source, principal kind and id.

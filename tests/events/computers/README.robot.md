# Computer integration checks

## Delegation and writer identity

Use independent examples with `parseEventByType` from `@opencrane/events/parse`.
A version 1 child has its own turn and thread and refers to an admission event.
A delegation start must name the child in the subject and identify Server as
the system writer. Earlier records identify two Computers and keep the earlier
outcome names. Mixing those formats must fail.

## Refusal records

Compare the registered `takeover.refused` definition with
`takeoverRefusedDataSchema` from `@opencrane/events-computers-control/control`.
The view stream carries the attempt, actor and conversation identifiers, a
digest and a fixed reason. Reject raw requests, Computer details and turn lists.

## Verification

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/computers/test`.
This private workspace declares only development dependencies. The image build
omits its tests and package link.

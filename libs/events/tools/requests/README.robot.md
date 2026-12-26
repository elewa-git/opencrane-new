# Tool request records

## Input checks

Use `addonRequestInputSchema` and `addonDecisionInputSchema` from
`@opencrane/events-tools-requests`. The request identifier is a UUID. The trimmed
name allows 1 to 200 characters, the purpose 1 to 2,000 and the decline reason
1 to 500. An optional HTTP or HTTPS link allows at most 2,048 characters.
The common text checks refuse a NUL or an unpaired surrogate.

## Saved changes

Use `AddonEventType` and `AddonOutcome` for saved names and decisions.
`addonRequestedDataSchema` requires `requestedBy`. The answer uses
`addonDecidedDataSchema` with `decidedBy` and the request ID.
The parser calls `validAddonEvent` to verify the subject `addon-<requestId>`,
the Server source and the matching human principal. Reject a Computer report.
Use `addonRequestEvents` in the [registry](../../main/src/registry.ts).

## Verification

The [registry tests](../../../../tests/events/tools/test/addon-requests.test.ts) cover
the subject, human actor and malformed input. Use `nice -n 10 npm run lint:event-writers`
to verify that commands still import the event names directly.

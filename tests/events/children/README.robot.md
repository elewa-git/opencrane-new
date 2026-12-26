# Child conversation integration checks

## Inputs and expected results

Keep wire examples independent of event name constants. Use `getEventDefinition`
from `@opencrane/events/event-lookup` to check registration and `parseEventByType`
from `@opencrane/events/parse` for the saved envelope and payload.
The request names the parent message and its earlier joins. A join at the same
position as the message is too late. The allowance is between 1 and 1,000 cents.

A retry must name the failure and use attempt two or three. A failure comes from
the Server system principal. Activation identifies the human requester. The
creation position precedes the first input. The activation and retry checks
also verify that their direct schemas reject a different event type.

## Execution and isolation

Use `nice -n 10 npx vitest run --maxWorkers=1 tests/events/children/test` from the root.
Vitest runs these files on ordinary CI workers. The suite has no public exports
and only development dependencies. It needs no broker, provider or Computer.
The package build excludes the tests and their npm links.

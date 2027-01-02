# Tool integration checks

## Requests and service starts

Use `parseEventByType` from `@opencrane/events/parse` for the complete envelope.
Use `@opencrane/events-tools-requests` to check request and decision inputs directly.
Keep `addon.requested` and `addon.decided` on the request subject. Verify the human
principal and reject text the projection cannot store. A service start binds a positive
startup access generation. A service observation requires a system principal and a command ID.

## Profile, release and dispatch

Use `getEventDefinition` from `@opencrane/events/event-lookup` to check registration.
A profile states the allowed built-in tools and image, inventory and version fields.
A repeated tool name or an extra command argument invalidates the whole profile.

Match the registered release to the direct checks in
`@opencrane/events-tools-credentials/release`. Older audit records carry less evidence
than current personal releases. A company release also needs the approval ID.
Verify `mcp.dispatch_admitted` uses the registered revision and schema digest.
Check local and remote dispatch examples with `@opencrane/events-tools-calls/dispatch`.
Keep wire examples independent of outcome and evidence constants.

## Execution

Run `nice -n 10 npx vitest run --maxWorkers=1 tests/events/tools/test` from the root.
This private workspace has development dependencies only. It needs no provider, broker
or running Computer.

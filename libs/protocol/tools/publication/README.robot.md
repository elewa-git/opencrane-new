# Tool publication checks

## Command and reply

Import the schemas and `isReadyPublication` from
`@opencrane/protocol-tools-publication`. `toolPublicationCommandSchema` picks
`commandId`, `expectedSequence` and `reviewRevision` from the
[publication intent](../../../events/tools/catalogue/src/publication.ts).
The [Server command](../../../tools/review/src/tool-policy.ts) also checks
the format of the command ID before saving it.

Use `PublicationResult` for the four publication states. `Unknown` is a
wire value that leaves the change unconfirmed. It does not make the
other fields optional. `toolPublicationStatusSchema` requires a record ID in `changeRef` for
`applying` and `unknown`. A `disabled` reply needs no reference.
A `ready` reply must also include a positive generation, fragment, record
and configuration digests, and the request and observation times.

## Checking the saved policy

`isReadyPublication` reads the [ToolPolicy](../policy/src/integrations.types.ts) type.
It rejects expired policies, future observations and observations that predate
the request. If a policy names a publication, the command, review revision and
fragment digest must match.

For first publication pass `true` as the third argument. Require the matching
gateway observation for that server, generation, configuration and time.
Its source position must follow the expected sequence and cannot exceed
the policy sequence.

## Verification

[Contract tests](test/tool-publication.test.ts) check malformed replies.
[Web tests](../../../../apps/web/src/app/features/tools/integrations/review/checks/publication-ready.spec.ts)
check command and revision matching and late replies.
[Server tests](../../../../apps/server/test/tools/catalogue/integration-publication.test.ts)
compare the policy with a live gateway acknowledgement.

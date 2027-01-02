# Tool revision checks

## Catalogue and review digests

Import the four operations from `@opencrane/events-tools-revisions`.
`catalogueDigest` keeps each name and revision, sorts by name and reads the
encoded list with [lossless JSON](../../json/README.robot.md).
`toolReviewDigest` covers `costCents` and `review`. Missing values become null.
A changed review can therefore require a new choice even if a tool name is unchanged.

## Validation

Pass a [checked discovery record](../catalogue/src/discovery.ts) to
`validateMcpCatalogue`. It throws if the accepted list is absent, has the wrong
count or repeats a name. Each definition must contain the saved name and an
object input schema. Optional output schemas and annotations must be objects.
Check the read-only and destructive hints, each revision and the recorded
catalogue digest before reusing a review.

## Server capabilities

`revisionContract` reads `capabilities.experimental.io.opencrane/expectedRevision`,
where `io.opencrane/expectedRevision` is a single JSON key. It returns the checked
text or `undefined` when absent. Ambiguous input throws. No server connection
or credentials are needed to inspect the declaration.

## Verification

[Revision examples](test/mcp-revision.test.ts) cover missing declarations,
large numbers and duplicate keys. [Projection checks](../../../projections/tools/policy/test/mcp-snapshot-security.test.ts)
exercise reviewed tool lists during replay.

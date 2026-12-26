# Saved tool fields

Read the [package guide](README.md) first.

## Schema and types

Import `toolReviewDefinitionSchema` from `@opencrane/protocol-tools-definitions`.
Import `ToolReviewDefinition`, `ToolReviewInput` and `ToolReviewField` as types
from `@opencrane/protocol-tools-definitions/types`.

[The review validator](src/tool-definition.ts) checks the name, the input
schema, and the fields used in both saved versions. Named input fields may
be JSON Schema objects or booleans. Missing properties give an empty field
list. A malformed field prevents review. Keep additional JSON fields in the
full definition so an administrator can inspect them before approval.

The required `name` is a string and `inputSchema` is an object.
`inputSchema.properties` is optional. When present it maps each name to
a boolean or an object. `outputSchema` and `annotations` must be objects
when present. Both `metadata` and `_meta` may contain any JSON value.

## Responsibilities of Web

[Web](../../../../apps/web/state/tools/comparison/tool-changes.ts) parses the saved
JSON text and checks the tool name before comparing the fields. This
package checks the saved description. It does not validate a live call or
authorise access to a server.

[Comparison tests](../../../../apps/web/state/tools/comparison/tool-changes.spec.ts)
check missing fields, limits, ordering and incomplete definitions.

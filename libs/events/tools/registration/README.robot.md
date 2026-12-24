# Tool server sources

## Registration

Import `ToolServerSource` from `@opencrane/events-tools-registration/source`.
The `kind` of `mcp.server_registered` is `remote` or `hosted`.
The [event data check](../../main/src/data.ts) selects the locator validator from
`@opencrane/events-tools-registration/locators`. Use `remoteLocatorSchema` for
addresses and `hostedLocatorSchema` for images.
A remote locator is an HTTP or HTTPS URL. A hosted locator is an image pinned by
its SHA-256 digest. A valid locator alone grants no permission to contact it.

## Replay

The [projection](../../../projections/main/src/mcp-catalogue.ts) uses the same
kind in `source_kind` and leaves the saved locator intact. Keep both wire values
stable and run the [package checks](README.md#how-to-run-or-test-it).

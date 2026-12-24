# Tool server sources

## Registration

Import `ToolServerSource` from `@opencrane/events-tools-registration/source`.
The `kind` of `mcp.server_registered` is `remote` or `hosted`.
Import `mcpServerRegisteredDataSchema` from `@opencrane/events-tools-registration/server`.
The [event data check](src/server.ts) selects the locator validator from
`@opencrane/events-tools-registration/locators`. Use `remoteLocatorSchema` for
addresses and `hostedLocatorSchema` for images.
A remote locator is an HTTP or HTTPS URL. A hosted locator is an image pinned by
its SHA-256 digest. A valid locator alone grants no permission to contact it.

## Hosted installation

Use `hostedImageInstallationSchema` from `@opencrane/events-tools-registration/installation`
for the initial attempt. Import `hostedImagePlatformSchema` and `HostedImagePlatform` from
`@opencrane/events-tools-registration/platform` for `linux/amd64` and `linux/arm64`.
[Destination checks](../../egress/src/egress.ts) require a saved public host
and port. The installation object must be complete. A registration can
request installation or declare [startup credentials](../credentials/README.robot.md).
The validator refuses a record that combines them.

## Replay

The [projection](../../../projections/main/src/mcp-catalogue.ts) uses the same
kind in `source_kind` and leaves the saved locator intact. Keep both wire values
stable and run the [package checks](README.md#how-to-run-or-test-it).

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

## Server stream

Import `validMcpIdentity` from `@opencrane/events-tools-registration/server`.
The [event parser](../../main/src/parse.ts) applies it to each entry whose
registered stream is `mcp`. Require a string `data.serverId` and the exact
subject `mcp-<serverId>`. The event’s own schema checks the other fields.
Service instances keep their [own checks](../instances/README.robot.md).

## Hosted installation

Use `hostedImageInstallationSchema` from `@opencrane/events-tools-registration/installation`
for the initial attempt. Import `hostedImagePlatformSchema` and `HostedImagePlatform` from
`@opencrane/events-tools-registration/platform` for `linux/amd64` and `linux/arm64`.
[Destination checks](../../egress/src/egress.ts) require a saved public host
and port. The installation object must be complete. A registration can
request installation or declare [startup credentials](../credentials/README.robot.md).
The validator refuses a record that combines them.

## First installation

Use `ToolRegistrationEventType.Registered` and `readHostedInstallation` from
`@opencrane/events-tools-registration/server` when reading the first installation.
The reader requires a human principal whose identifier matches `registeredBy`.
It returns the server identifier, pinned locator and checked installation.
A malformed payload, a remote server or a registration without a first attempt
returns no installation. Callers check which silo and stream they are reading,
which command they expect and whether the member may act.

The installer and [startup reviewer](../../../tools/credentials/startup/README.robot.md)
record a rejection as `mcp.server_rejected`. Use `ToolRegistrationEventType.Rejected`
when adding the refusal to the event registry or recording a startup refusal.

## Replay

The [projection](../../../projections/tools/register/src/mcp-catalogue.ts) uses the same
kind in `source_kind` and leaves the saved locator intact. Keep both wire values
stable and run the [package checks](README.md#how-to-run-or-test-it).

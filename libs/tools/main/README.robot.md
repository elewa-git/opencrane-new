# Tools imports

The [entry point](src/index.ts) exposes the following operations through
`@opencrane/tools`. Applications supply network clients, deadlines and database
connections. This package starts no service.

## Catalogue

[Discovery and gateway preparation](../catalogue/README.robot.md) cover
`remoteRequest`, `version`, `RemoteNetwork`, `discoverInventory` and `prepareGatewayConfigurationHandler`.
`captureHostedStart` requires a trusted `HostedCaptureTransport`. Ops supplies the
workload client to `stopMcpInstanceHandler`.

## Accounts

[Personal renewal](../accounts/README.robot.md) explains how
`prepareOAuthToolServers` handles individual failures.

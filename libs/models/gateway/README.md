# Model gateway

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Model gateway

**Connecting Agent Gateway to approved model and web access, preparing its launch and supporting its signed service commands**

A decision service address and a gateway program are selected → **Routes are prepared and the program is checked** → Agent Gateway receives its settings and launch command

Agent Gateway needs the right path for each kind of request. A wrong path could send a web
request past the service that decides whether it may proceed.

## Where it fits

The [gateway runtime](runtime/README.md) calls the route builders when it prepares the gateway
configuration. It includes the returned routes in that configuration.

The runtime package checks the selected program's digest, which identifies its exact contents. It
then writes private configuration and returns a launch command. It also handles usage reports. Only
the `apps/agent-gateway` service starts the process.

Service commands are signed service requests to manage account settings and change budgets. They
are handled separately from tool calls.

## Packages

- [Provider and web relay routes](routes/README.md)
- [Program checks, launch settings and usage reports](runtime/README.md)
- [Signed service commands](service-commands/README.md)

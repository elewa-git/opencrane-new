# Model gateway

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Model gateway

**Connecting Agent Gateway to approved model and web access and preparing its launch**

A decision service address and a gateway program are selected → **Routes are prepared and the program is checked** → Agent Gateway receives its settings and launch command

Agent Gateway needs the right path for each kind of request. A wrong path could send a web
request past the service that decides whether it may proceed.

## Where it fits

The main models library requests these routes when it assembles the gateway settings. It uses
the returned routes as part of that configuration.

The runtime package checks the selected program's digest, which identifies its exact contents. It
then writes private configuration and returns a launch command. It also handles usage reports. Only
the `apps/agent-gateway` service starts the process.

## Packages

- [Provider and web relay routes](routes/README.md)
- [Program checks, launch settings and usage reports](runtime/README.md)

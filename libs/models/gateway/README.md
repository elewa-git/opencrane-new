# Model gateway

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Model gateway

**Connecting Agent Gateway to approved model and web access**

A decision service address is supplied → **Gateway routes are prepared** → Agent Gateway receives the route settings

Agent Gateway needs the right path for each kind of request. A wrong path could send a web
request past the service that decides whether it may proceed.

## Where it fits

The main models library requests these routes when it assembles the gateway settings. It uses
the returned routes as part of that configuration.

## Packages

- [Provider and web relay routes](routes/README.md)

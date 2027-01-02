# Model Provider Operations

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Model Provider Operations

**Managing the connections that let assistants use AI models**

Ask to change a connection or start queued work → **Check permission, model choices and pauses** → Save the change or report whether work can start

Assistants need a working model connection before they can reply. Administrators need to change
or pause those connections without disrupting work already under way or losing track of who
pays.

## Where it fits

Administrators ask when they set up, review or pause a connection. Conversations and routines
ask before a member's work starts. Models also checks that the provider and model are still
available for each requested call. The answer shows what was saved, what would be affected or
why work must wait. The [technical guide](README.robot.md) has complete examples.

## Packages

- [Provider Lifecycle Changes](changes/README.md)
- [Provider and Model Availability](policy/README.md)
- [Provider Registry and Authorisation](registry/README.md)
- [Provider Draining and Turn Admission](turns/README.md)
- [Provider connection checks](verification/README.md)

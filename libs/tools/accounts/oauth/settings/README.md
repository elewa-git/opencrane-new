# OAuth Settings and Callback Path

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Tools and accounts](../../../README.md) › [Tool accounts](../../README.md) › [OAuth Tool Accounts](../README.md) › OAuth Settings and Callback Path

**Loading operator OAuth settings and tracking configuration edits**

Operator provides an OAuth settings file → **Load settings, record edits and supply callback path** → Server and gateway apply live settings

Tool sign-in relies on operator-approved provider settings staying current across processes.
Reading the settings file fresh on each check ensures a changed file closes old calls, while
event-logged digests track trusted edits.

## Where it fits

Server startup, personal OAuth routes and personal connection setup call this package for the
callback path and file-backed settings, while Agent Gateway personal dispatch loads current
settings per server. Callers use the returned path and live configuration to route callbacks
and validate active connections.

### Business logic

- Operator OAuth settings are read from disk on each check so file changes immediately close
  older calls.
- Trusted editors mark a tool server in the event log before changing its OAuth settings and
  record a digest once editing finishes.

[Settings loading and edit tracking](src/README.md) · [Technical guide](README.robot.md)

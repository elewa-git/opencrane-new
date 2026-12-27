# MCP tool decisions

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › MCP tool decisions

**Deciding how a requested tool may be used**

A tool request arrives with details of the current turn → **The request is checked against saved policy and the member's choice** → The caller refuses the request, seeks approval or continues

Administrators and members both need their tool choices respected. Without a shared decision, a
blocked tool could be treated differently from one request to the next.

## Where it fits

Model dispatch and Memory code use this area when they need a policy decision. They receive the
decision and remain responsible for any tool use that follows.

## Packages

- [Decide how a tool request may proceed](policy/README.md)

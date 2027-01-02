# MCP tool decisions

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Tools and accounts](../README.md) › MCP tool decisions

**Deciding how a requested tool may be used and recording the start of its dispatch**

A tool request arrives with details of the current turn → **The request is checked against saved policy and the member's choice** → The caller refuses the request, seeks approval or continues

Administrators and members both need their tool choices respected. Without a shared decision, a
blocked tool could be treated differently from one request to the next.

## Where it fits

MCP sending and Memory code use the policy package when they need a decision. They receive the
decision and remain responsible for any tool use that follows.

Approver sees only the permit operations in the dispatch package. The sender uses the same package
to check a permit and save a start that can be used only once, then contacts the tool. Agent
Gateway creates the sender, so Approver cannot send a request.

## Packages

- [Decide how a tool request may proceed](policy/README.md)
- [Check a permit request and record its dispatch](dispatch/README.md)
- [Send a permitted request](sender/README.md)

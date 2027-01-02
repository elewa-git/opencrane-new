# Signed passes for Computers and services

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Auth](../README.md) › Signed passes for Computers and services

**Identifying the Computer, turn or service behind a request**

A trusted caller supplies the identity and purpose for a pass → **This package signs the short-lived pass or verifies one already issued** → The receiving service checks current permission before acting

Services need to know which Computer, turn or command a request belongs to. A pass tied to one
purpose stops a file scan request from being reused to approve an image for installation.

## Where it fits

Server's turn credential code uses this package when preparing passes for assistant work. Agent
Gateway's budget command code uses the command check to match a request to its signed pass
before continuing.

### Business logic

```mermaid
flowchart TD
  decision{"Does the command match its pass?"} -->|Yes| accepted["The route checks current permissions"]
  decision -->|No| other["The command is refused"]
```

- Each pass names its intended audience and expires after a short period
- A valid pass identifies the requester, while each command route still checks the member's
  current permissions

[Pass signing and verification](src/README.md) · [Pass signing and verification tests](test/README.md) · [Technical guide](README.robot.md)

# Initial personal memory delivery

[OpenCrane](../../../README.md) › [Docs](../../) › [Process](../) › Initial personal memory delivery

**Bringing memory into a private chat**

Save the selected references → **Check and hand over the text once** → Render memories as labelled input

A private assistant needs the exact memories chosen for a request, supplied only after
current checks pass. This record covers that single handover and keeps the memories separate
from earlier exchanges and the new message. Starting a turn with the input and issuing
credentials were left as separate work.

One internal consumer receives the selected text and prepares it for the computer.

The server keeps the selected personal memories in memory until their references
have been saved. One internal consumer can then receive the exact selected text,
after current access, facts and deployment checks succeed. If validation fails before
delivery, a retry checks everything again and uses the same selected text. Once delivery
begins, even a lost reply cannot permit a resend. Other conversations can keep writing
while these checks run.

```mermaid
flowchart LR
  server["Server"] -->|prepares and records| memory["Personal memory"]
  memory -->|checks current results| collector["Deployment collector"]
  memory -->|checks then supplies once| input["Computer input renderer"]
  server -->|reads saved references| chat["Chat status"]
```

The computer input renderer labels the memories as JSON data and keeps them separate
from earlier exchanges and the new message. It refuses oversized input without shortening it.
Starting a native turn with this input and issuing credentials are still separate work.
The [contract and local checks](README.robot.md) describe the limits and remaining work.

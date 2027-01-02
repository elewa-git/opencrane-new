# Side conversation answer publication

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Conversations](../../README.md) › [Side conversations](../README.md) › Side conversation answer publication

**Reviewing an answer from a side conversation and publishing it to the parent chat**

A member picks an answer to share → **Review signing and publication checks run** → The verified answer is saved in the parent chat

Members need confidence that only the exact reply they approved reaches the parent chat.
Without signed review binding and live access checks, an expired approval, altered text or
restricted turn could be shared with the wrong audience.

## Where it fits

Server chat publication commands call the validators and workflow functions to issue ten-minute
review receipts and save publications, and chat routes look up visible parent links. Callers
receive a signed review, a saved publication or a refusal to report back to the member.

### Business logic

```mermaid
flowchart TD
  decision{"Already shared by an earlier attempt?"} -->|Yes| accepted["Check read access and return the saved result"]
  decision -->|No| other["Verify the review and posting access to publish"]
```

- A signed review expires after ten minutes and binds the exact answer text, source, audience
  and reviewer.
- Final answers must name a completed assistant message from a restricted turn that used only
  chat-shared information.
- New publications require live permission to post, and retries of an already saved publication
  require read access.
- Parent link lookups check both conversations and the starting message, withholding hidden
  details on mismatch.

[Publication workflow and parent origin lookup](src/README.md) · [Technical guide](README.robot.md)

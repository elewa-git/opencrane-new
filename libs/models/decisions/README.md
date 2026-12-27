# Model decision support

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Model decision support

**Deciding whether an assistant may use a model, personal tool or website during a conversation**

An assistant's request or a private command needs a decision → **These libraries check it against the saved conversation and current access** → The calling service completes its checks and responds

People need each decision to reflect the saved conversation, the correct caller and the current
turn. Without this evidence, a request could rely on incomplete history, the wrong identity or an
allowance that is no longer valid.

## Where it fits

The Approver application receives permission requests and uses the shared handler to answer them.
Agent Gateway uses the answer to allow or refuse a request. It is the only path for assistants'
model and tool calls, and it sends a tool request only after permission is given. Preparing access
to a personal tool does not authorise the call to be sent. The server, Agent Gateway and budget
service also use parts of this shared code. Only applications start listeners.

## Packages

- [Conversation evidence for decisions](conversation/README.md)
- [Private command contracts](commands/README.md)
- [Decision listener types](contracts/README.md)
- [Reusable permission handler](handler/README.md)
- [Turn tokens and spending allocations](turn-claims/README.md)
- [Current turn and access checks](activity/README.md)
- [Model call checks](model-admission/README.md)
- [Safe retries](retries/README.md)
- [Native calls and delegated turns](native-delegation/README.md)
- [Personal tool authority and access checks](tool-preparation/README.md)
- [Signed personal tool selection and turn checks](personal-tools/README.md)
- [Loaded notes, read receipts and Memory requests](memory/README.md)
- [Outbound web access](egress/README.md)
- [Verification keys and final provider permission](internal-routes/README.md)
- [Safe refusals](refusals/README.md)

[Technical guide](README.robot.md)

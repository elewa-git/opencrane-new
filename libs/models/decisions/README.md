# Model decision support

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Model decision support

**Deciding whether an assistant may use a model, personal tool or website during a conversation**

An assistant's request or a private command needs a decision → **These libraries check it against the saved conversation and current access** → The calling service completes its checks and responds

People need each decision to reflect the saved conversation, the correct caller and the current
turn. Without this evidence, a request could rely on incomplete history, the wrong identity or an
allowance that is no longer valid.

## Where it fits

The main models library uses this code when handling decisions, and Agent Gateway uses the answer
to allow or refuse a request. Preparing access to a personal tool does not authorise the call to be
sent. The server, Agent Gateway and budget service also use parts of this shared code.

## Packages

- [Conversation evidence for decisions](conversation/README.md)
- [Private command contracts](commands/README.md)
- [Turn tokens and spending allocations](turn-claims/README.md)
- [Current turn and access checks](activity/README.md)
- [Model call checks](model-admission/README.md)
- [Safe retries](retries/README.md)
- [Native calls and delegated turns](native-delegation/README.md)
- [Personal tool authority and access checks](tool-preparation/README.md)
- [Signed personal tool selection and turn checks](personal-tools/README.md)
- [Loaded notes and read receipts](memory/README.md)
- [Outbound web access](egress/README.md)
- [Verification keys and final provider permission](internal-routes/README.md)
- [Safe refusals](refusals/README.md)

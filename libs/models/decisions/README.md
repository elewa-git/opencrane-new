# Model decision support

[OpenCrane](../../../README.md) › [Libraries](../../README.md) › [Models and spending](../README.md) › Model decision support

**Deciding whether a model request in a conversation may go ahead**

A model request or private command needs a decision → **Shared libraries supply conversation evidence and command contracts** → The calling service completes its checks and responds

People need each decision to reflect the saved conversation and the correct caller. Without
both, a request could be judged on incomplete history or tied to the wrong identity.

## Where it fits

The main models library uses both parts when handling decisions. The server, agent gateway and
budget service also use parts of this shared code.

## Packages

- [Conversation evidence for decisions](conversation/README.md)
- [Private command contracts](commands/README.md)

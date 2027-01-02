# Conversation Key Storage

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Conversation projections](../README.md) › Conversation Key Storage

**Saving and reading the keys that protect conversations**

Take the conversation and secret → **Lock the key and save it** → Read the key when needed

Each member conversation has its own key, and without that key its history cannot be read.
Separate files mean that deleting one conversation's key leaves the others readable. Careful
saving also reduces the risk of a half-written key after a sudden stop.

## Where it fits

The server and the onboarding steps ask for a key when they save or read a member's
conversation. Administrators rely on the same files when they restore a system or check that it
is ready.

### Business logic

```mermaid
flowchart TD
  decision{"Is this the secret that locked the key?"} -->|Yes| accepted["Return the conversation key"]
  decision -->|No| other["Refuse to open the key"]
```

- Each conversation key has its own file, so deleting one does not affect another.
- A saved key can only be read with the same secret that locked it.

[Key storage and custody](src/README.md) · [Durability and wrapping tests](test/README.md) · [Technical guide](README.robot.md)

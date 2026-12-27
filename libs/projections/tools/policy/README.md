# Tool availability policy

[OpenCrane](../../../../README.md) › [Libraries](../../../README.md) › [Projections](../../README.md) › [Tool projections](../README.md) › Tool availability policy

**Deciding which reviewed tools are available**

Registrations, reviews and publication records are saved → **This package works out the current policy** → Server and Models code use the policy to assess tools

A tool can change after someone has reviewed it. Closing publication at that point keeps an old
approval from covering a new definition.

## Where it fits

The server's personal tools and add-on request code use this package, as does Models code for
tool handling. They work with the current policy and review state to decide which tools can be
offered.

### Business logic

```mermaid
flowchart TD
  decision{"Is the review still current?"} -->|Yes| accepted["A matching receipt can enable the tools"]
  decision -->|No| other["The tools stay unavailable"]
```

- A new policy starts with no available tools and no current review.
- A withdrawn, rejected or outdated review stops publication.
- A fresh hosted workload needs a new review before its tools can be published.

[Tool policy source](src/README.md) · [Tool policy tests](test/README.md) · [Technical guide](README.robot.md)

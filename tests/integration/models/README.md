# Model integration checks

[OpenCrane](../../../README.md) › [Tests](../../README.md) › [Integration tests](../README.md) › Model integration checks

**Taking a model request from permission and budget through to a provider reply, a tool call or a recovery**

A member or agent turn asks to use a model or tool → **These suites exercise the joined decisions, records and gateway behaviour** → Developers use the results to judge a change across package boundaries

A model call crosses permissions, budget limits, provider choice and saved history. A mistake
where they meet could spend money wrongly or act for the wrong member, even when each part
looks sound alone.

## Where it fits

Developers run these suites through the test runner when changing model behaviour. Results come
back per scenario and show which joined behaviour needs attention.

## Packages

- [Company account choices](accounts/README.md)
- [Account selection checks](account-selection/README.md)
- [Personal ChatGPT plan links](chatgpt/README.md)
- [Codex requests and tool calls](codex/README.md)
- [Provider availability and retirement](providers/README.md)
- [Provider choice within a turn](provider-turns/README.md)
- [Model admission checks](admission/README.md)
- [Model authority checks](authority/README.md)
- [Conversation history and shared access tests](conversations/README.md)
- [Account secret protection checks](credential-custody/README.md)
- [Private model command tests](decision-commands/README.md)
- [Model decision history tests](decision-history/README.md)
- [Delegated task history checks](delegation/README.md)
- [Gateway delivery checks](delivery/README.md)
- [Model dispatch checks](dispatch/README.md)
- [Outbound connection checks](egress/README.md)
- [Model gateway integration checks](gateway/README.md)
- [Tool publication and call timing checks](mcp/README.md)
- [Memory access and policy tests](memory/README.md)
- [Native call permission and spending checks](native-calls/README.md)
- [Ownership and membership checks](ownership/README.md)
- [Concurrent personal tool checks](personal-mcp/README.md)
- [Model budget recovery checks](recovery/README.md)
- [Model refusal checks](refusals/README.md)
- [Model call retry tests](retries/README.md)
- [Managed model call startup tests](startup/README.md)
- [Budget stop tests](stopping/README.md)
- [Model usage and settlement tests](usage/README.md)

[Test services, fixtures and recorded results](README.robot.md)

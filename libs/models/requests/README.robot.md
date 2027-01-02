# Model requests

[Model requests](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-requests` | [src/model-request.ts](src/model-request.ts) |
| `@opencrane/models-requests/types` | [src/model-request.types.ts](src/model-request.types.ts) |
| `@opencrane/models-requests/values` | [src/response-values.ts](src/response-values.ts) |

## Contract

- `requestSchema` validates streaming requests. Function tools take JSON arguments, while
  custom tools take text that follows a grammar.
- `AnswerField` and `ResponseEvent` keep reasoning separate from visible output and tool calls.
  Passing the input check does not grant access to a model or tool.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/requests
```

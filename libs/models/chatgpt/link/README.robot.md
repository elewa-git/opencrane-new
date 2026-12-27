# Personal plan linking and replies

[Personal plan linking and replies](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/models-chatgpt-link` | [src/link.ts](src/link.ts) |
| `@opencrane/models-chatgpt-link/types` | [src/link.types.ts](src/link.types.ts) |
| `@opencrane/models-chatgpt-link/responses` | [src/responses.ts](src/responses.ts) |
| `@opencrane/models-chatgpt-link/responses.types` | [src/responses.types.ts](src/responses.types.ts) |

## Contract

- `createReply` sends once because the provider may have processed a message even when its
  reply was lost.
- `ChatGptLink` exposes plan operations without the saved grant, and `ChatGptGrants` renews
  grants without returning tokens.
- Usage is optional and is read only after confirming an unexpired connection for the member.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/models/chatgpt/link
```

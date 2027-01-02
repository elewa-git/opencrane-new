# Conversation Key Storage

[Conversation Key Storage](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/projections-conversations-key-custody` | [src/keys.ts](src/keys.ts) |
| `@opencrane/projections-conversations-key-custody/custody` | [src/member-key-custody.ts](src/member-key-custody.ts) |

## Contract

- Runtime callers access wrapped storage and identities through `conversationKeys` and
  `onboardingKeyIdentity` backed by local files, Node crypto, event digests and `zod` checks.
- Crash cleanup deletes an incomplete file left before publication and clears the extra
  temporary name from an already published key.
- Separate custody inspection via `checkMemberKeyFiles` verifies local key files alongside
  writer cleanup of post-publish temporary names.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/projections/conversations/key-custody
nice -n 10 npx vitest run libs/projections/conversations/key-custody/test
```

# Side conversation requests and activation

[Side conversation requests and activation](README.md)

## Public imports

| Import | Source |
| --- | --- |
| `@opencrane/conversations-children-requests/activation` | [src/child-activation.ts](src/child-activation.ts) |
| `@opencrane/conversations-children-requests/failure` | [src/child-failure.ts](src/child-failure.ts) |
| `@opencrane/conversations-children-requests` | [src/child-requests.ts](src/child-requests.ts) |
| `@opencrane/conversations-children-requests/types` | [src/child-requests.types.ts](src/child-requests.types.ts) |
| `@opencrane/conversations-children-requests/root` | [src/child-root.ts](src/child-root.ts) |
| `@opencrane/conversations-children-requests/refusals` | [src/child-request-refusals.logic.ts](src/child-request-refusals.logic.ts) |
| `@opencrane/conversations-children-requests/saved-request` | [src/saved-child-request.logic.ts](src/saved-child-request.logic.ts) |
| `@opencrane/conversations-children-requests/first-input` | [src/child-first-input.procedure-step.ts](src/child-first-input.procedure-step.ts) |
| `@opencrane/conversations-children-requests/retry` | [src/child-retry.procedure.ts](src/child-retry.procedure.ts) |

## Contract

- `stageId` assigns a stable identity per stage from the parent message and silo, keeping
  `reviewChildRequest`, `requestChild`, `createRequestedChild`, `addChildFirstInput`,
  `activateRequestedChild` and `retryChildRequest` aligned on retries.
- `retryChildRequest` takes a `ChildRetryInput`. Only `retryId` and `failureEventId` may come
  from the requester. Read all earlier choices from the saved request.
- Every append described by `ChildWrite` stays bound to the reviewed stream position and
  original access deadline, including queued budget writes where the budget writer assigns the
  root ID.
- `allocateChildRoot` rejects paused or draining providers, replaced computers and reused
  threads, rechecking provider, computer and activation state before saving the allowance.
- Typed results including `ChildRequestRefused`, `ChildRequestClosed`, `ChildRequestChanged`,
  `ChildRequestRace` and `ChildRequestFailed` separate permanent refusals from retryable races
  and saved failures.

## Verification

```sh
nice -n 10 npm run typecheck -w libs/conversations/children/requests
```

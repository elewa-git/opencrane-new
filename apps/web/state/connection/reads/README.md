# Waiting for a saved change

After a command succeeds, its result can take a moment to appear in a
list. The website may read that list again without repeating the command.

## What it is responsible for

Space out the reads. Stop when the page closes, the deadline expires or
the caller accepts the reply. Let each feature decide which replies allow another read.

When a reply fails, log only its category. Do not expose a private response or a
member's connection names.

## Main files

[Read states](read-state.types.ts) keep a failed refresh separate from a refusal.
They identify an absent record on a detail screen and a refresh on a list.

[Request problems](request-problem.types.ts) give shared chat and My tools the
same words for unreadable replies and failed requests.

[Read retries](read-retry.ts) use a single deadline across all attempts.
The same file provides a cancellable wait for features that manage their own reads.

## How it connects

[Conversation reads](../../conversations/direct/requests/chat-api.ts) and
[member search](../../people/members/search/member-search-api.ts) decide whether
to retry. [Group changes](../../people/groups/requests/groups-api.ts) wait
between their own checks. The [connection service](../websocket.store.ts)
handles live updates separately.

## How to run or test it

Run the shared session and My tools tests for failed replies.
Use the [connection checks](../README.md#how-to-run-or-test-it).
The [wait tests](read-retry.spec.ts) cover the delay and cancellation.

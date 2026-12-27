# Chat commands

## Route and body

Import `chatCommandFields`, `chatInput`, `readChatCommand` and
`InvalidChatRequest` from `@opencrane/conversations-commands`.
Parse the body with `chatCommandFields` before passing the result to
`readChatCommand`. Each supplied field must be [JSON](../../protocol/json/README.robot.md).
Unknown fields are refused. Schema failures throw a Zod error.
`InvalidChatRequest` marks a conflicting route, recipient or plan choice.

Pass the signed-in member id to exclude a direct chat with oneself.
Creation takes the conversation id from the body. Posting a message and
stopping a turn take it from the route and refuse a second id in the body.
Omitting the session mode when supplying an assistant selects an assistant chat.
A new group takes 2 to 97 initial [participant ids](../../events/conversations/membership/src/groups.ts).

## Message and plan

Trim text before checking the 32,000 character limit. Omit the attachment list
or provide 1 to 100 file ids. Empty text requires at least one attachment.
The [saved message](../../events/conversations/turns/src/messages.ts) determines
the permitted execution mode.

Only a post may specify `useChatGptPlan: true`. A supplied `chatGptPlanOfferId`
requires that choice and must pass the [offer check](../../protocol/models/chatgpt/src/plan.ts).
Return the choice and offer id separately from the checked command. Server
checks entitlement. The caller cannot supply a private plan reference.

## Submission and storage

Use `ChatSubmission` and `ChatCommand` from `@opencrane/conversations-commands/types`.
A submitted mode is still unverified. After `chatInput.parse`, the checked
command carries only supported choices. The [writer](../main/src/turns/messages/commands.ts)
checks every command, including ones sent directly by workers.

## Access before writing

Import `ChatWriteAction` from `@opencrane/conversations-commands/write-check`
and `ChatWriteOperation` and `CheckBeforeChatWrite` from the
`/write-check.types` subpath. A retry checks permission to recover a saved
result. A new append also checks the proposed audience. Return the access
deadline to the writer or throw to refuse the request.

## Tests

[Request cases](test/request.test.ts) cover the attachment limits, an invalid
offer, a choice on a stop request and a second conversation id in a post.
Run them without Server, NATS, PostgreSQL or a Computer.

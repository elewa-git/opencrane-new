# Conversation lists

The [chat routes](../routes.ts) ask [conversation-list.ts](conversation-list.ts)
for one page after checking the signed-in member. It reads candidates from
Projections and asks Conversations which chats and titles the member may see.
It combines their summaries with the member’s own completed welcome.

The cursor ties the page to the member, search and visible choices. The reader
checks the list again before replying. It refuses a changed or incomplete
list so a cursor cannot disclose hidden chats.

Run the [list tests](../../../test/conversations/direct/lists.test.ts) with
`nice -n 10 npx vitest run apps/server/test/conversations/direct/lists.test.ts`.

# Selecting tools for a turn

## Tool offers

Import `buildTurnTools` from `@opencrane/tools-offers/turn-tools`.
The [server state](src/turn-tools.types.ts) is `TurnToolServerState` in
`@opencrane/tools-offers/types`. It uses the published modes and a review
action from the saved discovery record.
[Selection](src/tool-review.logic.ts) checks the saved review and requires the
same definition revision, zero cost and a supported mode. Ask also needs review
details and a caller that can wait for approval. At most 20 servers fit in a
48 KiB list. The complete turn has a 120 KiB limit. Each definition has a
32,768 character limit. The Computer accepts at most 200 characters each for
the server name and version. Check a definition with the [message JSON reader](../../protocol/json/README.md)
but send its original text, including deeply nested schema fields. Conversations owns the [delivery type](../../conversations/tools/src/tool-delivery.ts).

Import `turnToolLogTag` from `@opencrane/tools-offers/log` for omitted servers and
failures while preparing an offer. The log identifies the operation without naming a member or
account. [Chat delivery](../../../apps/server/src/chat/turns/bridge-conversation.ts)
still sends a turn without tools when the offer cannot be built.

The private builders accept only the fixed Memory definitions. The
[deployment check](src/recall-qualification.ts) is exported as
`@opencrane/tools-offers/recall-qualification` for the evidence collector.
It checks all nine results against the source, image and environment. A copied
list cannot reuse an approval. Server still owns the private connection and
[qualification requirements](../../../apps/server/README.robot.md#personal-recall-qualification-p4-15-pr-5a-first-part).

## Turn access

Import `turnToolReaders` from `@opencrane/tools-offers/turn-readers`.
Import its [options](src/turn-tools.types.ts) from `@opencrane/tools-offers/types`.
The [readers](src/turn-tool-readers.ts) use the supplied store, silo and
access binding. The policy and assistant reads each have a ten-second deadline.
The caller checks the requester and assistant grants separately.

Personal tool preparation and missing-key notices share `turnToolReaders`. Its selection
reader calls [assistantMayUsePersonalKey](../credentials/consent/README.robot.md)
before an offer or signed selection. Missing
lists allow only the owner’s personal assistant. Explicit empty lists allow none.
Trusted turn preparation refreshes a selected OAuth account before the selected account
check and assistant creation read run together. Missing-account status reads do not refresh.
They count an otherwise current OAuth account awaiting renewal as connected, so expected
expiry does not show a missing-key notice. Turn offers still require an unexpired token. Assistant consent
uses `readPersonalKeyAssistant`, which retains the first creation and reads only new events.

Run `nice -n 10 npx vitest run apps/server/test/conversations/turns/tools/turn-tool-readers.test.ts`
against the local test services. The [consent tests](../../../apps/server/test/connections/credentials/personal-key-consent.test.ts)
also check the effect of a change to the assistant list.

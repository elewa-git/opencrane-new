# Initial Memory for personal turns

## Initial access and preview

Import `initialMemoryAccess` from `@opencrane/memory-initial-delivery/access`.
Confirm saved membership before using OpenFGA, the permission service. Check
that membership events have been applied. Reuse permission results only within
this load. At confirmation check membership positions first. A change to the
Memory catalogue needs a verified renewal. Keep the original deadline.

Import `turnMemoryPreview` from `@opencrane/memory-initial-delivery/preview`. Check its
request with `previewParams` from `@opencrane/memory-initial-delivery/preview-schemas`. Read the
chat creation event and check the requester, posting rights, running turn and
computer generation. Pass the thread to `memoryReadPermission` for discovery.
Add the scope for each Recall check. Both use the saved policy locally, without
sending a tool request. Select permitted preferences and pinned facts from one
projection generation. Read supporting history before the final
access checks. Limit the preview to 32 references and 16 KiB. Recheck keys
after the last asynchronous access check.

## Initial delivery

Call `prepareInitialMemory` from `@opencrane/memory-initial-delivery/delivery`
with the Memory options and the turn identity. Reject any caller-supplied
evidence of readiness. [Isolation](../../isolation/README.md) checks
the private key directory and files. Keep the same directory identity
through preparation, loading and release.

Save `agent.memory_context_recorded` on the conversation stream first
with action `prepared`, then with `loaded` when Server calls `load()`.
Keep the text in the live request only. A load does not dispatch the turn.
Before `consume()` hands the block to Server, check current grants, the
recorded turn and the selected revisions. Clear the text before calling
the consumer. A lost reply cannot cause a second handover.

## Delivery checks

[Delivery policy](src/delivery-policy.ts) lists the permission streams checked
before saving a preparation or a load and releasing the selected text.
Use the [Memory event values](../../events/memory/context/src/values.ts) to record
the action and delivery. The [read contract](../../protocol/memory/reads/src/read-values.ts)
supplies the collection and fact categories for preview. A receipt does not dispatch a turn.

## Tests

Use the [Server test services](../../../apps/server/README.robot.md#test-dependencies)
and run `nice -n 10 npx vitest run --maxWorkers=1 apps/server/test/memory/delivery/initial`.
The [release checks](../../../apps/server/test/memory/delivery/initial/release/README.md)
cover rechecks, lost replies, changed grants and the handover to the original turn.
Check the [welcome access tests](../../../apps/server/test/identity/welcome/onboarding-memory-access.test.ts)
when changing how membership is checked.

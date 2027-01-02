# Publication workflow and parent origin lookup

[OpenCrane](../../../../../README.md) › [Libraries](../../../../README.md) › [Conversations](../../../README.md) › [Side conversations](../../README.md) › [Side conversation answer publication](../README.md) › Publication workflow and parent origin lookup

Start with the publication workflow to follow how conversation histories load, review receipts
get signed and answers publish.

## Main files

- [publications.ts](publications.ts) — Checks access, lets the member review an answer and shares
  it with the parent
- [publication-result.logic.ts](publication-result.logic.ts) — Checks that the chosen answer still stands
- [review-signature.logic.ts](review-signature.logic.ts) — Signs a review and checks it when the member
  confirms
- [saved-publication.logic.ts](saved-publication.logic.ts) — Recognises an answer that has already been shared
- [publication-refusal.logic.ts](publication-refusal.logic.ts) — Reports a review that can no longer be used
- [origin.ts](origin.ts) — Links a side conversation to its parent when the member may see both
- [publication.types.ts](publication.types.ts) — Describes a review, the loaded histories and one
  attempt to publish
- [publication.validators.ts](publication.validators.ts) — Checks the review and publish requests
  and the saved turn details

[Verification](../README.robot.md#verification)

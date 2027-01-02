# Discovery and inspection

Use the [four schemas](src/discovery.ts) through `@opencrane/events-tools-catalogue`.

## Review events

Use `ToolReviewEventType` from `@opencrane/events-tools-catalogue/review` when recording
or replaying a review, mode change or publication request. A saved publication
requests a Gateway update. The [Gateway receipt](../gateway/README.md) confirms the result.

## Discovery

Replay `ToolDiscoveryEventType.HostedStartObserved` to identify the admitted
workload in saved hosted server records. No service writes new starts.
The previous review and publication no longer apply, even for the same image.

Use `ToolDiscoveryEventType.Discovered` and `ToolDiscoveryEventType.ToolsChanged`
from `@opencrane/events-tools-catalogue` to identify new catalogue revisions.
`ToolDiscoveryEventType.Checked` records an inspection. For
`ToolInspectionOutcome.Unchanged`, provide the digest, start and expiry.
The current review still applies to the same catalogue. For
`ToolInspectionOutcome.Failed`, provide the start and a reason code.
A failure cannot supply a new expiry.

Check the platform in `mcpHostedRunSchema` with the same [platform check](../registration/src/platform.ts)
that registration and scanning use.
Use `sameHostedRun` on validated runs during replay. Require the same
image digest, platform, Pod UID, workload specification digest and generation.
A missing run cannot match. The order of the stored fields has no effect.

`mcpServerDiscoveredDataSchema` checks a server id, count and schema digest.
The optional accepted and rejected lists have at most 1,000 entries each.
A saved definition has at most 32,768 characters. Raw discovery data has at
most 65,536. A reviewed tool can describe one to twenty named arguments.
When a price is present, only zero cents is accepted.

## Review and publication

Use `@opencrane/events-tools-catalogue/modes` for `ToolAccountMode`, `ToolMode`
and their validators, `accountModeSchema` and `toolModeSchema`. Account choices
are `none`, `personal` and `company`. Discovery can omit the account choice.
A review must state it. When changing an individual mode, members and
administrators supply a tool name of one to 200 characters. Check it with
`toolChoiceNameSchema` from the same module.

Use `@opencrane/events-tools-catalogue/review` for the accepted review, rejection
and mode change schemas. `ToolReviewEventType` names the review, mode change,
publication and withdrawal events. A withdrawal clears publication and cancels
pending approvals for that revision. A review lists at most 1,000 tools. The mode is
`allow`, `ask` or `block`. A mode change can omit the connection and tool revision
when replaying older records.

Use `@opencrane/events-tools-catalogue/publication` for the publication intent,
the published server and withdrawal. Requests include the expected sequence,
review revision and fragment digest. Older publications can identify only the
server and the person who published it.

## Time and identity

Discovery accepts two dates or neither. The interval from inspection to
expiry is between zero and `maxCatalogueLifetimeMs` (300,000 milliseconds)
inclusive. The clock starts with the first request, before any tool pages arrive.
`mcpCatalogueCheckedDataSchema` distinguishes an unchanged result from a
failed inspection with a short reason. `mcpHostedRunSchema` identifies the
image, platform, Pod and workload generation. `mcpHostedStartObservedSchema`
adds the server and admission expiry.

## Verification

[Event Store](../../../event-store/main/src/append-checks.logic.ts) checks the catalogue
contents as part of the write. Checking the shape alone cannot verify a tool
revision, authenticate the server or grant permission to dispatch a tool.

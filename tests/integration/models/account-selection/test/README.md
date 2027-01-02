# Account choice and catalogue renewal

[OpenCrane](../../../../../README.md) › [Tests](../../../../README.md) › [Integration tests](../../../README.md) › [Model integration checks](../../README.md) › [Personal account selection tests](../README.md) › Account choice and catalogue renewal

These tests address the risk of using the wrong account, outdated consent or an expired
catalogue.

## Main files

- [catalogue-renewal-history.test.ts](catalogue-renewal-history.test.ts) — Check that an
  expired catalogue with a long check history renews from new events only
- [connection-selection.test.ts](connection-selection.test.ts) — Check that saved profile and
  choice records rebuild one current selection
- [oauth-selection.test.ts](oauth-selection.test.ts) — Check that personal OAuth selection
  respects explicit choice, current scopes, expiry and requester separation

[Verification](../README.robot.md#verification)

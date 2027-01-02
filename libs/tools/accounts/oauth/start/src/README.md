# Sign-in start and callback handling

[OpenCrane](../../../../../../README.md) › [Libraries](../../../../../README.md) › [Tools and accounts](../../../../README.md) › [Tool accounts](../../../README.md) › [OAuth Tool Accounts](../../README.md) › [OAuth Sign-In Attempts and Callbacks](../README.md) › Sign-in start and callback handling

Begin with the sign-in start orchestration to see how locks and authority checks gate each
request, then inspect attempt preparation, callback claiming and failure wrapping.

## Main files

- [oauth-attempt.ts](oauth-attempt.ts) — Prepare private OAuth custody values and build
  consent URLs
- [oauth-callback.ts](oauth-callback.ts) — Validate returning callbacks under the profile lock,
  store codes privately and yield single-use claims
- [oauth-failure.ts](oauth-failure.ts) — Wrap sign-in failures so Server handlers keep private
  diagnostics out of serialised replies
- [oauth-start.ts](oauth-start.ts) — Validate trusted sessions, check member and profile
  authority and publish personal OAuth start events
- [models](models/README.md) — Describes a prepared sign-in attempt
- [oauth-request.schema.ts](oauth-request.schema.ts) — Check the session and account details that each
  sign-in step receives
- [oauth-setup.logic.ts](oauth-setup.logic.ts) — Check the server's sign-in settings against its review

[Verification](../README.robot.md#verification)

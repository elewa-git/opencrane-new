# Private provider checks

## Gateway verification

Server imports [verificationReply](src/verification.ts) from
`@opencrane/protocol-models-provider-checks`. HTTP 200 must name
`provider.verification_requested`, the requested provider ID, its reviewed
revision, the saved change ID and a positive sequence. Only HTTP 403 can
carry `unknown_price`. Other refusals can use 400, 402, 409 or 503.
Discard private fields. Fail an unrecognised reply without confirming the change.

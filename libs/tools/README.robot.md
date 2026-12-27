# Tools imports

Use each operation through its own package export. Server and Ops supply
network clients, deadlines and database connections. Agent Gateway owns
the workers that discover remote tools and apply the approved catalogue.

## Tool delivery

After consuming a permit, the dispatcher selects the [local HTTP sender](local/README.robot.md)
for an installed route or the [remote HTTPS sender](remote/README.robot.md)
for a checked remote address. Only the latter can attach a personal account key.

## Personal profile checks

Read [registered addresses](credentials/registration/README.robot.md#server-status)
from `@opencrane/tools-credentials-registration/server`. Find the reviewed
identity tool through `@opencrane/tools-credentials-registration/identity`.
Check the [selected profile](credentials/selection/README.robot.md) with
`selectedPersonalAccount` from `@opencrane/tools-credentials-selection/personal`.
The caller supplies both histories before checking permission for the current request.
Neither check grants permission to send a key.

Rebuild the [recorded generations](credentials/history/README.robot.md) with
`foldConnection` from `@opencrane/tools-credentials-history/personal`.
It accepts events from one profile. The caller must still check current access.

Import account comparisons from `@opencrane/tools-credentials-profiles/account`.
Use [the conditional writer](credentials/profiles/README.robot.md#conditional-write)
only after credential verification and staging have finished.

## Personal key approval

Import `ApprovalChannel` from `@opencrane/tools-credentials-approval/channel`.
Use [the approval protocol](credentials/approval/README.robot.md) only between
Gateway and Approver. [Verification](credentials/verification/README.robot.md)
carries the candidate from Server to Gateway on a different connection.

## Tool credential release

Use the [release checks](credentials/release/README.robot.md) for an agent’s
approved call. Supply the saved decision and account records. The checks never
load a secret or consume the permission.

## Approvals

Server imports `readOriginalCallStatus` and the `RetainedCall` reply type
directly from [Approvals](approvals/README.robot.md). A status result never starts a
second call. Models still owns approval decisions and saved retry requests.

## Hosted tool instances

Use [the checked commands](instances/main/README.robot.md) and [the instance result contract](instances/results/README.robot.md)
in Server and the checked commands. No route should import the history reader.

## Tool review

Use the [review and publication contracts](review/README.robot.md) for the saved
administrator choices. Only the review commands, hosted registration and the
hosted scan request may use the conditional writer.

## Catalogue

Use [catalogue approval](catalogue-approval/README.robot.md) for the reference and
reply to a single page request. The operation has no personal account fields.

Import [each operation](catalogue/README.robot.md#direct-imports) from its
own subpath. The Tools account package no longer loads the catalogue.

[Registration](catalogue/README.robot.md#registration) supplies
`remoteReference`, `registerRemote` and `discoveryStatus`.
For a startup contract, import `startupContractRejection` directly from
[`@opencrane/tools-credentials-startup/registration`](credentials/startup/src/startup-credentials.ts).
Use `prepareGatewayConfigurationHandler` from `@opencrane/tools-gateway-configuration/prepare`. For
[discovery](catalogue/README.robot.md#remote-catalogue), import `remoteRequest`
from `@opencrane/tools-discovery/remote` and `RemoteNetwork` from
`@opencrane/isolation-network-https/types`.
To check the returned tool list, import `discoverInventory` directly from
[`@opencrane/agents-catalogue/discover`](catalogue/README.robot.md#reviewing-a-catalogue).
Import `captureHostedStart` from [`@opencrane/tools-hosted-capture`](hosted/capture/README.robot.md).
Only the capture tests supply a trusted `HostedCaptureTransport`. Ops supplies the
workload client to `stopMcpInstanceHandler`.

Agent Gateway supplies the monitor to the private launcher.
Use the [worker](gateway/configuration/src/configuration-worker.ts),
[delivery](gateway/delivery/src/gateway-delivery.ts) and
[renderer](gateway/delivery/src/gateway-renderer.ts) directly from
`@opencrane/tools-gateway-configuration/worker`, `/delivery` and `/renderer`.
The [catalogue guide](catalogue/README.robot.md) also covers `mcpCatalogueWatch`,
`gatewayConfigurationWorker`, `gatewayDelivery`, `renderGatewayConfiguration`,
`GatewayRenderSettings`
and installation of the Memory tool policy.
[Add-on requests](addons/README.robot.md) belong to `@opencrane/tools-addons`.

`extendToolAvailability` adds explanations to the member inventory.
For one tool, the [Server route](../../apps/server/src/integrations/access/explanation-routes.ts)
uses the [Catalogue entry](catalogue/README.robot.md#access-explanations) directly.
Keep the individual policy and grant readers private to their packages.

## Hosted images

The [image reader](images/inputs/README.md) calls [publisher verification](images/verification/README.md),
then calls `inspectHostedLicences` and `inspectHostedVulnerabilities` directly
with the current image and operator settings. The [worker](../../infra/clamav/image-worker.mjs)
collects those checks before it can report a result. [Hosted admission](catalogue/README.robot.md#hosted-image-admission-receipts)
provides `registerHosted`, `hostedRegistrationChange`, `requestHostedCheck`,
`readHostedAdmission`, `readHostedImageScanAttempt` and `foldHostedAdmission`.
The [Ops writer](../../apps/ops/src/dispatcher/images/image-admission-writer.ts)
requires the original private proof to record a result.

## Accounts

[Missing accounts in chat](accounts/README.robot.md#missing-accounts-in-chat)
supplies `personalConnectionNeeds` to the signed-in member’s chat route.
[Company account choice](accounts/README.robot.md#company-account-choice)
supplies `changeCompanyOptIn`, `CompanyOptInConflict` and `CompanyOptInInputInvalid`.
Server uses these exact error classes to report a conflict or invalid request.
[Ops](../../apps/ops/src/worker.ts) registers `connectionCleanupHandler` for
[saved changes](accounts/README.robot.md#automatic-connection-cleanup).
It starts [scanConnections](accounts/README.robot.md#scheduled-connection-scans)
after checking subscriptions. Neither operation runs during replay.
[Account setup](account-setup/README.robot.md) opens the configured connection store.
Server receives the key submission and consent methods and can start the renewal worker.
The [account options](accounts/README.robot.md#account-services) expose
`GroupOptions` and `PersonalOAuthDependencies` to Server.
[Sign-in requests](accounts/README.robot.md#personal-sign-in-request) use
`beginPersonalOAuth` and `personalOAuthHandoffSchema`.
`PersonalOAuthHandoff`, `PersonalOAuthCallback` and `PersonalOAuthContext`
describe the cookie contents, provider reply and inputs supplied by Server.
`personalOAuthCallbackPath` names the shared [callback route](accounts/README.robot.md#oauth-callback).
`finishPersonalOAuth` checks the callback, recovers or confirms the account
and saves the member’s choice. `personalOAuthStatus` checks the selection.
`cancelPersonalOAuth` checks that the provider declined the original request.
See [callback and claim rules](accounts/README.robot.md#private-callback-claim).
[Profile lists and sign-in checks](accounts/README.robot.md#personal-profiles)
provide the signed-in member’s profile page and available sign-in method.
[Profile status and earlier changes](accounts/README.robot.md#own-saved-profile-metadata)
cover `readOwnConnectionProfile`, `readOwnConnectionChange` and `readOwnSelectionChange`.
The [admin readers](accounts/README.robot.md#admin-personal-profile-metadata)
are `readAdminConnectionProfile` and `readAdminDisableChange`.
[Saving a personal key](accounts/README.robot.md#saving-a-personal-key) covers
`savePersonalKey`, `PersonalKeyDependencies` and `PersonalKeySaveInput`.
[Settings changes](accounts/README.robot.md#recording-oauth-settings-edits)
explain `startOAuthConfigurationChange` and `finishOAuthConfigurationChange`.
[Personal renewal](accounts/README.robot.md#personal-renewal) explains how
`prepareOAuthToolServers` handles individual failures.
[Renewal](accounts/README.robot.md#saving-an-oauth-refresh) supplies
`personalOAuthRefresh` and `PersonalOAuthRefreshOptions`.
[Local revocation](accounts/README.robot.md#local-oauth-revocation)
explains which change `revokePersonalOAuth` confirms.
`readCurrentCompanyProfile` checks the saved account against its credential.
`oauthConfigurationFromFile` supplies current settings for one server.

# Account selection contract

## Inputs

Import `selectedPersonalAccount` from `@opencrane/tools-credentials-selection/personal`.
Supply the profile and registered server histories in stream order, then the
selected profile record. For OAuth, supply the configuration loader. Include
the tool name when checking a particular call.

## Result

A mismatch returns `null`. When refusing a personal call, use `personalUnavailable`
from `@opencrane/tools-credentials-selection/personal` to keep the profile and
credential details private. Success identifies a generation and profile revision,
an expiry and a way to recheck the configuration. The caller must check current
permission, consent and expiry before releasing any credential.

## Key and OAuth checks

The key path checks the verified identity against the original account and
the reviewed read-only identity tool. That tool must cost zero cents.
The OAuth path checks the issuer, endpoint, configuration, policy and granted
scopes. Missing or invalid settings cannot confirm a selection.
Import `SelectionConfigurationUnavailable`
from `@opencrane/tools-credentials-selection/oauth`.
Import `SelectedProfile`, `PersonalToolContext`, `OAuthConfigurationLoader` and
`PreparePersonalOAuth` from `@opencrane/tools-credentials-selection/types`.
The callback requests renewal. It does not authorise a call.

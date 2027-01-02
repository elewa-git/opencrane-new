# Personal API keys

An admin chooses **Needs a personal key** during tool review and names a read-only,
zero-cost tool. That tool must accept `{}` and return a successful MCP tool result
whose `structuredContent.subject` is a stable account identifier. The review stores
`accountMode: personal` and `identityTool` through the normal conditional append.
The tool definitions and the connection are still reviewed and published separately
from member and assistant grants.

## Save and choose

All routes require an authenticated member of the current organisation. Writes also
require the exact Origin. Replies use `Cache-Control: no-store`.

- `GET /api/my/tools` returns the names and ids of the organisation's registered
  servers, the signed-in member's status and whether they can manage a connection.
  The route takes no query parameters and returns no account metadata, grants
  or destinations. A ready server without an account requirement needs a current
  member grant. A server that needs a personal account also needs a verified
  selection. Chat checks the chosen assistant's grants and consent separately.
  Members can open their own saved profiles for revoke if a grant ends.
- `GET /api/my/tools/:serverId/connection` returns the current `connectionId`,
  `identityTool`, `selectionRevision`, optional `selectedProfileId` and optional
  `allowedAssistantIds`. Consent controls must match the selected profile before editing. The server must be published, personal and
  granted to that member.
- `POST /api/my/tools/:serverId/profiles/:profileId/key` accepts `action` (`create`
  or `rotate`), `connectionId`, `changeRef`, `expectedSequence`, `expectedGeneration`
  and `material`. Material is a single API key, at most 4,096 printable ASCII bytes.
  The server sets the append deadline. The body limit is 8,192 bytes.
- After verification, the member explicitly chooses **Use this key**. This calls the
  existing selection command. Connecting a key alone never selects it.
- `POST /api/my/tools/:serverId/selection` accepts personal select fields
  `connectionId`, `profileId`, `profileRevision`, `changeRef`, `expectedSequence`
  and optional `allowedAssistantIds` (at most 100 ids). The body limit is 24,576 bytes. The authenticated caller
  owns the choice. There is no admin override. Each list edit appends one
  `connection.selected` and raises the choice revision. A pass for the old revision
  is refused even if the same assistant remains allowed. Missing lists mean only
  the owner’s personal assistant when read. An empty list allows nobody. Selecting
  another key without a list preserves the saved consent.
- Existing profile, original-change and selection-change GETs recover saved outcomes.
  An original verified bearer save reports `identityStatus: verified`. This does not
  prove current usability.
- `GET /api/my/tools/needs?assistantId=<id>` returns names and ids for granted servers
  whose tools the turn builder omits because the requester has no verified selection
  or has not allowed this assistant. The latter carries `reason: assistant_not_allowed`.
  It uses the same readers and builder as turn admission. Its failure does not close
  or refuse the conversation.

Server checks the member and the grant. It sends the candidate, member, silo,
MCP, connection and saved revision to Gateway over mutually authenticated TLS.
Approver receives only the identifiers and revision. It checks the grant and
the published tool. The verification agent receives the tool name and requests
it once. Gateway confirms permission after resolving the address, then adds the
key to the outgoing HTTPS header. The call carries empty arguments, the reviewed
catalogue digest and the protocol version. It uses the same HTTPS address, certificate,
address-pinning and bounded-response checks as other remote calls. There is no retry.
The credential-checked demo accepts this call through its `who_am_i` tool. After
staging, the command checks membership and current grants again and binds their exact
streams to the append. Remote calls never run inside that short write check.

Only successful identity evidence is stored with the normal bearer activation:
`verification.toolName`, `toolRevision` and safe `account` metadata. The credential
itself is staged through the existing secret-store adapter and never enters an event.
Identity subjects that echo the key or a continuous part of at least eight characters
are refused, including base64, percent-encoded and nested URL-encoded text.
Identity verification and dispatch use the same check for encoded credential copies.
A changed account blocks the replacement. Unverified and blocked keys are unavailable
for tool offers and releases. OAuth keeps its existing settings and scope checks.

Invalid input returns 400; missing session 401; refused access 403; failed identity
verification 422 with `identity_unverified`; other unavailable or uncertain writes 503.
Refusal replies also carry a `reason` from the named `PersonalConnectionReason` union:
`no_session`, `wrong_organisation`, `wrong_origin`, `wrong_silo`, `access_required`,
`invalid_input`, `identity_unverified` or `unavailable`. These labels contain no
provider details. Gateway logs fixed labels for remote identity and TLS failures. Server logs
a failed verification or a local custody failure. Neither service logs raw
transport messages or credential-bearing adapter fields.
A 422 happens before staging or append and permits a corrected key. After an uncertain
write, the form keeps only the original profile id and change reference. A missing
receipt remains unknown and never permits a resend. No response returns key material.

## Browser handling

My tools clears the password input before waiting for a save reply, on access loss,
on a server change and on destruction. Browser storage contains only change references
and profile ids. The verified account is shown after an own-profile read. The member
must explicitly select the key before returning to chat; no earlier request is resent.
My tools shows **Assistants that may use this key** under each saved key. The owner’s
personal assistant starts on; usable shared assistants start off. A selected key’s
checkboxes save through the same conditional selection command. Chat links to
My tools when an assistant is refused, without naming the key’s account. The release
check repeats consent and revision checks; grants alone never release a key.
A definite selection conflict clears that refused reference and reloads the current
revision and selected profile. A definite invalid-input or size refusal clears the
unpublished reference; an uncertain selection still requires the original status read.

## Runtime settings

`CONNECTION_CUSTODY_FILE` supplies the existing private Kubernetes secret-store
configuration to server, models and dispatcher processes. OAuth additionally uses
`MCP_OAUTH_CONFIGURATION_FILE`; bearer keys require no OAuth settings.
The dev stack supplies a namespace-scoped, short-lived Kubernetes identity and a
private Unix socket shared with the models container. It removes the namespace when
the secondary stack is released. No new secret store or runtime dependency is added.

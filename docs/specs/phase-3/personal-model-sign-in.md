# Personal model sign-in and usage

Account and Spending now support linking a personal ChatGPT account behind
[approved hosted configuration](../../../libs/models/README.robot.md#chatgpt-account-linking).
Admins can also connect an organisation OpenAI key on Spending. Linking leaves
the current chat payer unchanged. Plan usage is available through ChatGPT.
The remaining work for [personal model use](https://github.com/elewa-git/opencrane-new/issues/1173)
includes live authorisation, refreshing grants, model routing and usage reporting.

## Personal chat decisions

On 15 December 2026 the owner deferred live registration. Use a test provider for
the installed journey. A managed model remains company-paid. A member may choose
a separate personal ChatGPT option even when the company has no budget left.
The company's configured provider alone must never hide the personal option.
Require current access, a permitted model, consent and a confirmed test for that
account and model. A pause or revocation still applies.

Only Models may send the selected subscription model request directly to the
approved provider. Keep the computer on its authenticated route. Route all other
network access and MCP through the proxy. Keep Memory behind gateway and IAM
checks. A personal plan grants no tool permissions or extra network access.

Under Account, offer **Continue with ChatGPT** when the installation can support the
flow. Show the selected account and the payer before sending a message. Confirm plan
access once on first use. Keep **Using ChatGPT plan** and
[Manage usage](https://chatgpt.com/settings/usage) close to the composer for eligible
personal turns. Keep the organisation's monthly euro balance in its own card.
See [OpenAI's sign-in and usage guidance](https://developers.openai.com/siwc/ui-ux-guidelines).

The member can disconnect or sign in again. A provider sign-in without permission to
use the plan is incomplete for inference. Explain what is missing. Require a successful
test turn for the chosen model before showing it as available. A model list alone
does not prove access.

Show each confirmed usage window independently, with remaining percentage, local
reset date and time, and last update. For example, when the provider reports both a
five-hour and a weekly window, label each bar. Never extrapolate one from the other.
Use the provider's window duration and reset timestamp. Expired, missing or stale
data shows “Limits unavailable” and a link to manage usage. Expose a meter with a
text equivalent. Show available manual resets and expiry only when the provider
reports them. A missing count differs from zero. Viewing the count cannot use a
reset. Keep the member's account and limits private in shared chats.

## What needs to be proved

- **Hosted access.** The pilot is hosted by Elewa. The
  [OpenAI guide](https://developers.openai.com/siwc/token-sharing-open-source)
  directs remotely hosted and paid apps to a separate application process. Verify
  eligibility for this installation before requesting a real account. An open-source
  licence alone does not establish access. For eligible self-hosting, persist an opaque
  host id per host and bind each registration to its member and selected workspace.
- **Token handling.** Only the models process can read provider tokens. Bind consent
  to the signed-in member, current session, issuer, state and PKCE attempt. Exchange,
  verify, store, refresh and revoke behind that boundary. Persist encrypted secrets
  in the existing secret store. Keep only opaque references and lifecycle events in
  business records. Never forward personal credentials to a computer, chat, log or
  receipt. The [app-server example](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server)
  hands a credential to a child process, which would cross this boundary here.
- **Inference.** Keep the authenticated computer proxy. Its current request path sets
  `max_output_tokens` in [proxy.ts](../../../apps/computer/src/proxy.ts).
  The [organisation reservation](../../../libs/models/src/state.ts) uses this bound.
  The [plan API](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)
  requires streaming without storage and rejects that field. Give an eligible personal
  request its own provider serialisation in models. Preserve model permissions,
  conversation checks, supported local tool controls and the organisation path's hard
  spending bound. Test the actual request shape, including tool calls.
- **Usage evidence.** The [pinned Codex implementation](https://github.com/openai/codex/blob/rust-v0.159.2/codex-rs/app-server/src/request_processors/account_processor.rs#L1115-L1162)
  reads limits for a ChatGPT account. Today's local proxy credentials do not supply
  that identity. Verify whether the eligible hosted integration provides equivalent
  windows tied to the same account. Do not copy a desktop session, poll private
  endpoints, or calculate plan percentages from token spend.
- **Other providers.** Keep provider-specific consent, authorised scopes and status
  mapping separate from the common member, payer and storage rules.
  [Anthropic's rules](https://code.claude.com/docs/en/legal-and-compliance)
  distinguish a user signing into unmodified Claude Code from third-party use
  of subscription tokens. The latter is outside this proposal.

## Payment and recovery

Confirm the explicit payer choice against the saved turn when admitting a request.
Use the creator's connection for authorised personal work. For shared work and
routines the creator chooses the payer. In a shared subchat require the creator's
consent and show who pays. Check membership and tool grants before allowing a
participant to send a message or start a turn. Exercise both real write routes.
Keep the credential inside models and use it only for that creator's authorised work.
Record the payer reference for the turn. Never charge a personal call against the
organisation's budget.

| Situation | Behaviour |
| --- | --- |
| Company model selected | Show the company payer before sending. Check its budget and charge actual usage. |
| Personal option selected and confirmed | Use the creator's plan for eligible calls. Apply the provider's limits. Leave company spending unchanged. |
| Expired or revoked after refresh | Warn the creator, offer reconnection and identify the organisation payer before a subsequent budgeted turn. |
| Usage limit reached | Keep the draft, show Manage usage and any verified reset time. Offer an allowed company model for a deliberate new send. Check its budget and never retry automatically. |
| Temporary error or uncertain turn | Retain credentials, show the failure and avoid replay or switching payer. |

Follow the provider's [error classifications](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery).
A declined consent, an unavailable service and a confirmed revocation are different outcomes.

## Acceptance on a fresh installation

Use a local stand-in with separate accounts, signed identities, a token endpoint,
controlled clock, Responses stream and optional limit data. At 1280 and 390 pixels,
check consent, cancellation, wrong state, missing plan permission, success, reload,
refresh, revocation, disconnect and two independent usage windows. Exercise unknown
and stale data, quota exhaustion and network loss. Assert no secrets escape models.

Prove that one member completes a personal turn with no organisation charge while a
second member stays on the budgeted key. At the organisation cap, allow the tested
personal option and refuse a company turn. Exhaust the personal allowance and verify
that no company call occurs until the member switches and sends a new message.
In a shared chat, confirm creator billing while hiding the creator's plan details
from participants. Recheck the payer when a routine starts. Record the stand-in
result separately from an authorised real provider run.

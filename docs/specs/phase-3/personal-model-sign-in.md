# Personal model sign-in and usage

Account and Spending now support linking a personal ChatGPT account behind
[approved hosted configuration](../../../libs/models/main/README.robot.md#chatgpt-account-linking).
Admins can also connect an organisation OpenAI key on Spending. Linking leaves
the current chat payer unchanged. On a fresh development installation, a
simulated provider supplied a reply, renewed the grant and reported limits
for the selected account. The private chat used Memory through the gateway.
[Personal model use](https://github.com/elewa-git/opencrane-new/issues/1173)
still needs live sign-in, provider readings and verification of reset use.
Personal payment for shared tasks and routines remains separate work.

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
flow. Keep account details and connection controls there. In private chat, show
the model and who pays beside the message box. A ChatGPT subscription can cover
different models. Confirm access to the selected model on first use.
Open **AI usage** beside the member’s name to see the selected plan’s limits
or the organisation budget and spending by model. For a personal plan, link to
[Manage usage](https://chatgpt.com/settings/usage) in ChatGPT.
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

## Who runs the installation

A member signs in to OpenCrane through the organisation first. Linking ChatGPT
records the member’s account. It grants no OpenCrane permissions.
Keep the organisation key separate. Never use one employee’s Codex login as the
default account for a company.

### Elewa hosts the service

For a [remotely hosted app](https://developers.openai.com/siwc/token-sharing-open-source),
use [OpenAI’s interest form](https://openai.com/form/sign-in-with-chatgpt-interest/).
Choose **Sign in and ChatGPT plan use for AI requests**. Describe the hosted
service and the separate installations run by customers.

When [OAuth apps](https://platform.openai.com/oauth-apps) is available, register
a staging client with the exact HTTPS origin and `/api/me/chatgpt/callback`.
Keep production separate. Once the client exists, members of its OpenAI Platform
organisation can [test sign-in during review](https://developers.openai.com/siwc/request-client-id).
ChatGPT workspace membership alone is insufficient. This sign-in test does not
establish permission to use a plan. The current OpenCrane connector requires
hosted plan access. Keep it disabled until that access is confirmed.

### A company runs its own installation

Keep the callback, member grants and storage in that installation. Confirm with
OpenAI whether the company needs its own registered client for the company’s
domain. Do not distribute a common client secret with the installer. For ChatGPT
Business, [workspace permissions and spending limits](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites)
also apply. Each member must choose the intended account and workspace.

OpenAI describes [registration for open-source clients](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)
and a [self-hosted VM flow](https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms).
A qualifying client keeps a stable host identity and separate registrations
for each account and workspace. The browser callback is local. The VM guide
covers a selected account. Confirm eligibility for a shared web installation
before adopting this flow. OpenCrane currently supports only the registered
HTTPS callback.

### Which usage figures belong to the member

[OpenClaw’s Codex integration](https://docs.openclaw.ai/plugins/codex-harness#saved-account-usage)
reads limits for a chosen Codex profile. Its [app-specific ChatGPT integration](https://github.com/openclaw/openclaw/blob/main/docs/providers/openai/authentication.md)
links to ChatGPT for usage. An app can have its own weekly limit within the overall plan allowance.

The [Codex app-server](https://learn.chatgpt.com/docs/app-server) can report
usage windows and optional manual resets through `account/rateLimits/read`.
Use only a reading verified for the member’s current plan. Use the reported
available count, since the provider may list only some expiry dates. Keep an
unknown count distinct from zero. Reading the page must never use a reset.

## What needs to be proved

- **Token handling.** Only the models process can read provider tokens. Bind consent
  to the signed-in member, current session, issuer, state and PKCE attempt. Exchange,
  verify, store, refresh and revoke behind that boundary. Persist encrypted secrets
  in the existing secret store. Keep only opaque references and lifecycle events in
  business records. Never forward personal credentials to a computer, chat, log or
  receipt. The [app-server example](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server)
  hands a credential to a child process, which would cross this boundary here.
- **Inference.** Keep the authenticated computer proxy. Its current request path sets
  `max_output_tokens` in [proxy.ts](../../../apps/computer/src/gateway/proxy.ts).
  The [organisation reservation](../../../libs/budgets/replay/src/state.ts) uses this bound.
  The [plan API](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)
  requires streaming without storage and rejects that field. Give an eligible personal
  request its own provider serialisation in models. Preserve model permissions,
  conversation checks, supported local tool controls and the organisation path's hard
  spending bound. Only Models may contact the subscription endpoint for inference.
  The computer still uses its authenticated proxy. Send tool calls, Memory and other
  network traffic through the same gateway checks as an organisation turn. Memory
  enforces the member's and assistant's permissions on every operation. A personal
  plan gives the provider no direct access to tools or Memory.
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
| Usage limit reached | Keep the draft. Show any confirmed reset time and offer a reset in ChatGPT when one is available. Offer a permitted company model. Check its budget and wait for the member to send. |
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

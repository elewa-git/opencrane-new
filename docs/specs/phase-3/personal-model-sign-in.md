# Personal model sign-in and usage

Account and Spending now support linking a personal ChatGPT account behind
[approved hosted configuration](../../../libs/models/README.robot.md#chatgpt-account-linking).
Admins can also connect an organisation OpenAI key on Spending. Linking leaves
the current chat payer unchanged. Members can check plan usage in ChatGPT.
Offline tests with a simulated provider covered renewal, disconnection,
model replies and the usage display. [Personal model use](https://github.com/elewa-git/opencrane-new/issues/1173)
still needs a working route from the chat composer, confirmed provider access
and a source of live usage readings for each account.

## Proposed personal chat experience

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
text equivalent. Keep the member's account and limits private in shared chats.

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
  `max_output_tokens` in [proxy.ts](../../../apps/computer/src/proxy.ts).
  The [organisation reservation](../../../libs/models/src/state.ts) uses this bound.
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

Choose the payer at turn admission. Personal chats use their creator's connection.
Shared work and routines use the creator of that work, never the last participant.
Keep the credential inside models and use it only for that creator's authorised work.
Record the payer reference for the turn. Never charge a personal call against the
organisation's budget.

| Situation | Behaviour |
| --- | --- |
| No personal connection | Use the configured organisation key and enforce its budget. |
| Personal access confirmed | Use the creator's plan for eligible calls. |
| Expired or revoked after refresh | Warn the creator, offer reconnection and identify the organisation payer before a subsequent budgeted turn. |
| Usage limit reached | Keep the draft, show Manage usage and any verified reset time. Leave paid fallback off pending a decision on exhaustion. |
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
second member stays on the budgeted key. Then refuse a turn at the organisation cap.
In a shared chat, confirm creator billing while hiding the creator's plan details
from participants. Recheck the payer when a routine starts. Record the stand-in
result separately from an authorised real provider run.

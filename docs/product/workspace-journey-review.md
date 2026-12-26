# From an invitation to a useful reply

**Pilot review, 13 December 2026.** A person has finished setup when they can do the
work they arrived to do. Save each step independently so a failed model check never
makes someone repeat the survey. The final test for personal chat is a real answer
that the person can still read after a reload.

## The journeys

These are findings from the [pilot plan](../../plan.md#workspace-and-connected-apps),
the browser routes and their server handlers. Local means the change is in this branch.
The last column is work to verify or improve. No row claims a live installation pass.

| What someone is trying to do | Current behaviour and local changes | What remains |
| --- | --- | --- |
| Claim and set up an organisation | Claim and Overview explain the next step. An admin can open Models & providers without completing their personal welcome. | Check the first owner, an invited admin and a regular member in distinct sessions. Require fresh task data before declaring an organisation ready. |
| Invite and join | The invitation decides whether to assign a personal assistant. An explicit choice to go without one no longer shows an endless preparation message. | Allow an admin to check outstanding invitations and issue a replacement. Closing the invitation panel clears the only copy of the link. Keep the original secret private. |
| Finish or skip welcome | A saved survey, approved preferences and a saved answer are distinct. A skip permits workspace browsing. Personal chat explains how to finish. A team-only invitation offers human conversations. | Check reload after each save, delayed assignment and a revoked invitation on a fresh install. |
| Get a first answer | Welcome checks current setup before offering a fresh session. Workspace checks again, blocks a known failure and offers a role-appropriate action. A recheck never sends a message. | Test the first actual reply, a later provider outage, recovery and reload. A long message can cost more than the minimum allowance. |
| Start, find and resume a session | Search includes loaded titles. Private and shared assistant drafts stay separate. Newer edits survive a late confirmation. Confirmed files stay with their draft until delivery can be checked again. | Drafts live only in the open page. Failed uploads need another attempt after switching. Older attachments may need earlier history. Give a definitive failure its own safe exit from a queued send. |
| Message a colleague or group | Direct and group conversations have their own entry points and drafts. Personal model setup does not block shared assistant sessions. Read-only restores block assistant sends. | Check membership removal while typing, group history, reconnect and archive with two real accounts. |
| Use a shared assistant | The session identifies the shared assistant. Existing restrictions on uploads and shared storage still apply. | Show model and spending availability separately from computer readiness. Replace manual identifiers during ownership transfer with a person picker. |
| Approve a tool and stop a turn | The active turn keeps Stop available. Approval wording separates waiting from a saved decision. | Verify refusal, expiry and a late decision in two tabs. Ensure a failed send never repeats a tool action. |
| Browse or request an app | Popular names filter the actual organisation list. Missing entries open an editable request. Existing draft text takes priority. Missing links have a recovery message. | Verify that the reviewer can fulfil a request and the member can find the published app. Test partial suite access and withdrawal. |
| Connect and return to work | Review permissions, sign in and check the original account. A replaced attempt cannot resume another tab's sign-in. An unconfirmed callback returns to My tools. The member decides when to send. | Test a real provider, cancellation, expiry, refresh and revocation. A verified account still needs matching person and assistant grants. |
| Register and publish an integration | Registry search supplies candidate addresses. An admin confirms the address, reviews tools, publishes and grants access. Published changes explain when access takes effect. | Prove unchanged public and protected servers, changed tools and revoked grants. Overview still lacks a dependable publication check. |
| Connect a model and pay for replies | Admins can configure OpenAI and edit euro limits on Spending. A reply can take reported spending over the limit. Later paid calls pause. Members can link their own ChatGPT account on configured installations. | Verify payer selection on a funded account. Linking a subscription leaves the payer unchanged. [Personal model routing and plan usage](../specs/phase-3/personal-model-sign-in.md) still need live verification and implementation. |
| Manage memory, files and the live desktop | Existing screens distinguish saved facts, upload delivery and the live connection. A file receipt alone cannot enable Send. | Check consent, removal, scanning failure, computer loss and reconnection against running services. File browsing and some account preferences remain incomplete. |
| Understand administration history | The history screen filters by time. An exact reference can fall outside the default date range. | Open a referenced event directly or explain how to widen the range. Hide unfinished destinations or clearly mark them, including Routines. |

## Which apps to highlight

[OpenBot’s discovery code](https://github.com/CopilotKit/OpenBot/blob/main/app/src/lib/apps/discovery.ts#L1-L15)
resolves six shortcuts against the deployment’s directory. They are Slack, Google Drive,
Gmail, Notion, GitHub and Linear. [Claude’s top connectors](https://claude.com/marketplace/connectors-plugins)
also include Microsoft 365, Google Calendar, Canva, Figma, Atlassian, Asana and HubSpot.
These lists change. They describe discovery, and do not establish a licence or a server
that another product can use.

Start with **Microsoft 365, Odoo, Google Workspace, Slack, Notion, GitHub and Linear**.
Use familiar names such as Office 365, Teams, Outlook, Gmail and Drive. A match for
one product does not give access to the rest of its suite. For example, if Outlook is
available and Teams is restricted, the shortcut shows both with their own controls.
If no app matches, ask what the person wants to do and let them edit the request.

Odoo is a shortcut to matching entries in the organisation’s list. Sales and
Accounting can have different permissions. A missing Odoo entry opens a draft
request. The shortcut does not install a server or grant access. An admin must
review and publish an MCP server for Odoo and grant access through the usual
catalogue controls. To check personal access, use two accounts and the same draft
order. Confirm that the authorised account can read it and the other is refused.

[Microsoft Work IQ](https://learn.microsoft.com/en-us/microsoft-365/copilot/extensibility/work-iq/mcp/overview#authentication)
uses Microsoft Entra ID and publishes its sign-in configuration through protected
resource metadata. OpenCrane currently checks remote tool lists without credentials.
It distinguishes a sign-in challenge from denied access. To try that Microsoft
endpoint, implement [MCP authorisation](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
for protected discovery, check the target resource and review the tools before publication.
Showing a Graph permission in a consent preview proves only what was requested.

The first Microsoft 365 trial should answer a concrete question about an email and
a meeting. Start with the minimum read permissions needed. Check that sending and
deleting are blocked before describing them that way. Test two separate accounts,
cancel sign-in, withdraw access and confirm the other account still works. Expand
to Teams, SharePoint and OneDrive only as each capability is approved and tested.
[Claude’s Microsoft connector](https://claude.com/marketplace/connectors/microsoft-365)
is a useful reference for the range of tasks.

## Where to simplify

- Keep one [chat setup read](../../apps/server/src/chat/commands/personal-chat-setup.ts).
  Reuse provider selection, access and spending rules. Avoid an extra persistent
  ready flag that goes stale when an admin changes a model. Actual sends still
  check current permissions and reserve the price of the request.
- Use the [official MCP Registry](https://modelcontextprotocol.io/registry/about)
  for discovery and the organisation catalogue for approval. Store the review
  of each address and tool version locally. A search result alone cannot establish
  that an endpoint works, is approved or has safe permissions.
- Present one app and the next useful action. Keep endpoint review, account
  verification and the two grants separate internally. Do not make members
  diagnose those records or manually assemble identifiers.
- Keep the monthly euro budget and any future provider quota separate. Label
  whose account is paying, the time window and the last successful update.
  Unknown usage must remain unknown.

## How to verify

Local checks use Angular tests, model and server fixtures, and a Chromium build
with sample API responses. The browser exercise covers blocked welcome through
recheck to a new chat and partial Microsoft access. At 320, 390, 768 and 1,280
pixels it also checks Odoo results, unsent requests, missing setup, consent review
and both discovery refusals. The welcome, conversation list and tool
policy captures also use simulated data.

For a fresh installation run the [packaged provider journey](../../infra/package/provider-journey.test.mjs)
with separate owner, admin and member sessions. Begin with a missing default, enable
a working model, verify a reply and reload it. Remove the model or reduce the
budget and check the next entry again. Test a second invitation without a personal
assistant. Then run the app trial above against a reviewed endpoint. Record live
results separately from browser fixtures.

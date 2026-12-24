# Current workspace dependencies

Start with an application to see which packages it loads. Follow the links to
each package for its callers, tests and the work it owns. Each row lists direct
OpenCrane dependencies from the workspace manifest. An import runs in the caller’s
process. The [runtime diagram](../../ARCHITECTURE.md) shows network connections.

## Application imports

```mermaid
flowchart LR
  admin-api["apps/admin-api"] -.-> admin-apiLibs["admin-permissions, admin-requests, auth<br/>event-store, observability, people<br/>projections"]
  agent-gateway["apps/agent-gateway"] -.-> agent-gatewayLibs["models"]
  approver["apps/approver"] -.-> approverLibs["authz, models, models-pricing<br/>observability"]
  budget["apps/budget"] -.-> budgetLibs["models, projections"]
  computer["apps/computer"] -.-> computerLibs["events, events-fields, isolation<br/>models"]
  ops["apps/ops"] -.-> opsLibs["agents-personal-onboarding, auth, authz<br/>budgets-ceilings, budgets-pages, computers<br/>event-store, events, events-agents<br/>events-definitions, events-envelope, events-fields<br/>events-grants, events-people-membership, handlers<br/>isolation, memory, memory-changes<br/>models, observability, people<br/>projections, secrets, tools<br/>tools-catalogue"]
  server["apps/server"] -.-> serverLibs["admin-overview, admin-permissions, admin-requests<br/>agents-personal-onboarding, agents-shared, auth<br/>authz, budgets-ceilings, budgets-choices<br/>budgets-pages, budgets-replay, computers<br/>computers-lifecycle, computers-viewing, conversations<br/>event-store, events, events-agents<br/>events-budgets, events-computers, events-computers-viewing<br/>events-conversations, events-conversations-prose, events-conversations-reports<br/>events-conversations-turns, events-definitions, events-effects<br/>events-envelope, events-fields, events-grants<br/>events-models-providers, events-people-membership, events-people-ownership<br/>events-tools-catalogue, events-tools-credentials, events-tools-registration<br/>files, files-submission, isolation<br/>memory, memory-changes, memory-history<br/>memory-recall, models, models-pricing<br/>models-spending-cursors, observability, people<br/>projections, protocol, protocol-computers-inventory<br/>protocol-computers-viewing, protocol-connection-checks, protocol-json<br/>protocol-models-budgets, protocol-models-chat-default, protocol-models-spending<br/>protocol-organisation-overview, protocol-people-groups, protocol-people-inventory<br/>protocol-people-members, protocol-people-updates, protocol-record-history<br/>protocol-record-receipts, protocol-tools-approvals, protocol-tools-call-status<br/>protocol-tools-installation, protocol-tools-permissions, protocol-tools-register<br/>secrets, tools, tools-approvals<br/>tools-catalogue, tools-discovery, tools-dispatch"]
  web["apps/web"] -.-> webLibs["protocol, protocol-agents-onboarding, protocol-agents-persona<br/>protocol-agents-shared, protocol-agents-survey, protocol-agents-welcome<br/>protocol-computers-destinations, protocol-computers-inventory, protocol-computers-viewing<br/>protocol-conversations, protocol-identity-sessions, protocol-memory-changes<br/>protocol-memory-reads, protocol-memory-receipts, protocol-memory-save<br/>protocol-models-access, protocol-models-budgets, protocol-models-chat-default<br/>protocol-models-effects, protocol-models-providers, protocol-models-spending<br/>protocol-organisation-overview, protocol-people-groups, protocol-people-inventory<br/>protocol-people-members, protocol-people-ownership, protocol-people-removal<br/>protocol-people-updates, protocol-record-history, protocol-record-ids<br/>protocol-record-receipts, protocol-status, protocol-tools-access<br/>protocol-tools-approvals, protocol-tools-definitions, protocol-tools-installation<br/>protocol-tools-permissions, protocol-tools-register"]
```

## Packages

Names below use the `@opencrane/` scope. See the [allowed import order](dependencies.md#allowed-library-imports)
for the rules that apply when adding a dependency.

| Workspace | Import name | Direct dependencies |
| --- | --- | --- |
| [`apps/admin-api`](../../apps/admin-api/README.md) | `admin-api` | `admin-permissions`, `admin-requests`, `auth`, `event-store`, `observability`, `people`, `projections` |
| [`apps/agent-gateway`](../../apps/agent-gateway/README.md) | `agent-gateway` | `models` |
| [`apps/approver`](../../apps/approver/README.md) | `approver` | `authz`, `models`, `models-pricing`, `observability` |
| [`apps/budget`](../../apps/budget/README.md) | `budget` | `models`, `projections` |
| [`apps/computer`](../../apps/computer/README.md) | `computer` | `events`, `events-fields`, `isolation`, `models` |
| [`apps/ops`](../../apps/ops/README.md) | `ops` | `agents-personal-onboarding`, `auth`, `authz`, `budgets-ceilings`, `budgets-pages`, `computers`, `event-store`, `events`, `events-agents`, `events-definitions`, `events-envelope`, `events-fields`, `events-grants`, `events-people-membership`, `handlers`, `isolation`, `memory`, `memory-changes`, `models`, `observability`, `people`, `projections`, `secrets`, `tools`, `tools-catalogue` |
| [`apps/server`](../../apps/server/README.md) | `server` | `admin-overview`, `admin-permissions`, `admin-requests`, `agents-personal-onboarding`, `agents-shared`, `auth`, `authz`, `budgets-ceilings`, `budgets-choices`, `budgets-pages`, `budgets-replay`, `computers`, `computers-lifecycle`, `computers-viewing`, `conversations`, `event-store`, `events`, `events-agents`, `events-budgets`, `events-computers`, `events-computers-viewing`, `events-conversations`, `events-conversations-prose`, `events-conversations-reports`, `events-conversations-turns`, `events-definitions`, `events-effects`, `events-envelope`, `events-fields`, `events-grants`, `events-models-providers`, `events-people-membership`, `events-people-ownership`, `events-tools-catalogue`, `events-tools-credentials`, `events-tools-registration`, `files`, `files-submission`, `isolation`, `memory`, `memory-changes`, `memory-history`, `memory-recall`, `models`, `models-pricing`, `models-spending-cursors`, `observability`, `people`, `projections`, `protocol`, `protocol-computers-inventory`, `protocol-computers-viewing`, `protocol-connection-checks`, `protocol-json`, `protocol-models-budgets`, `protocol-models-chat-default`, `protocol-models-spending`, `protocol-organisation-overview`, `protocol-people-groups`, `protocol-people-inventory`, `protocol-people-members`, `protocol-people-updates`, `protocol-record-history`, `protocol-record-receipts`, `protocol-tools-approvals`, `protocol-tools-call-status`, `protocol-tools-installation`, `protocol-tools-permissions`, `protocol-tools-register`, `secrets`, `tools`, `tools-approvals`, `tools-catalogue`, `tools-discovery`, `tools-dispatch` |
| [`apps/web`](../../apps/web/README.md) | `web` | `protocol`, `protocol-agents-onboarding`, `protocol-agents-persona`, `protocol-agents-shared`, `protocol-agents-survey`, `protocol-agents-welcome`, `protocol-computers-destinations`, `protocol-computers-inventory`, `protocol-computers-viewing`, `protocol-conversations`, `protocol-identity-sessions`, `protocol-memory-changes`, `protocol-memory-reads`, `protocol-memory-receipts`, `protocol-memory-save`, `protocol-models-access`, `protocol-models-budgets`, `protocol-models-chat-default`, `protocol-models-effects`, `protocol-models-providers`, `protocol-models-spending`, `protocol-organisation-overview`, `protocol-people-groups`, `protocol-people-inventory`, `protocol-people-members`, `protocol-people-ownership`, `protocol-people-removal`, `protocol-people-updates`, `protocol-record-history`, `protocol-record-ids`, `protocol-record-receipts`, `protocol-status`, `protocol-tools-access`, `protocol-tools-approvals`, `protocol-tools-definitions`, `protocol-tools-installation`, `protocol-tools-permissions`, `protocol-tools-register` |
| [`libs/admin/overview`](../../libs/admin/overview/README.md) | `admin-overview` | `events`, `protocol-organisation-overview` |
| [`libs/admin/permissions`](../../libs/admin/permissions/README.md) | `admin-permissions` | `admin-requests`, `auth`, `authz`, `computers-destinations`, `event-store`, `events`, `events-agents`, `events-envelope`, `events-fields`, `events-models-providers`, `events-people-membership`, `models`, `models-pricing`, `people`, `projections`, `protocol-computers-destinations`, `protocol-models-access`, `tools-catalogue` |
| [`libs/admin/requests`](../../libs/admin/requests/README.md) | `admin-requests` | `auth`, `models`, `people` |
| [`libs/agents/personal/onboarding`](../../libs/agents/personal/onboarding/README.md) | `agents-personal-onboarding` | `authz`, `conversations`, `event-store`, `events`, `events-agents`, `events-definitions`, `events-envelope`, `events-people-membership`, `handlers`, `people`, `projections`, `protocol-agents-survey`, `protocol-agents-welcome` |
| [`libs/agents/shared`](../../libs/agents/shared/README.md) | `agents-shared` | `authz`, `conversations`, `event-store`, `events-agents`, `events-fields`, `models-pricing`, `people`, `projections` |
| [`libs/auth/main`](../../libs/auth/main/README.md) | `auth` | `event-store`, `events`, `events-computers`, `events-computers-viewing`, `events-definitions`, `events-egress`, `events-fields` |
| [`libs/authz/main`](../../libs/authz/main/README.md) | `authz` | `event-store`, `events`, `events-definitions`, `events-envelope`, `events-grants`, `events-people-membership`, `events-people-ownership`, `handlers`, `observability`, `projections`, `protocol` |
| [`libs/budgets/ceilings`](../../libs/budgets/ceilings/README.md) | `budgets-ceilings` | `authz`, `budgets-replay`, `event-store`, `events-budgets`, `events-envelope`, `people` |
| [`libs/budgets/choices`](../../libs/budgets/choices/README.md) | `budgets-choices` | `auth`, `budgets-pages`, `event-store`, `events-agents`, `events-budgets`, `events-computers`, `events-fields`, `events-people-membership`, `models-decision-request`, `people`, `projections`, `protocol-models-budgets` |
| [`libs/budgets/pages`](../../libs/budgets/pages/README.md) | `budgets-pages` | `budgets-replay`, `event-store`, `projections` |
| [`libs/budgets/replay`](../../libs/budgets/replay/README.md) | `budgets-replay` | `budgets-reservations`, `events`, `events-budgets`, `events-envelope`, `events-fields`, `events-models-usage`, `models-pricing` |
| [`libs/budgets/reservations`](../../libs/budgets/reservations/README.md) | `budgets-reservations` | `events`, `events-envelope`, `events-models-usage` |
| [`libs/budgets/writer`](../../libs/budgets/writer/README.md) | `budgets-writer` | `event-store`, `events-definitions`, `events-envelope`, `events-fields` |
| [`libs/computers/destinations`](../../libs/computers/destinations/README.md) | `computers-destinations` | `authz`, `event-store`, `events-egress`, `isolation`, `models`, `people`, `protocol-computers-destinations` |
| [`libs/computers/lifecycle`](../../libs/computers/lifecycle/README.md) | `computers-lifecycle` | `auth`, `authz`, `conversations`, `event-store`, `events`, `events-computers`, `events-conversations`, `events-conversations-turns`, `events-envelope`, `events-people-membership`, `handlers`, `isolation`, `models`, `observability`, `people`, `projections` |
| [`libs/computers/main`](../../libs/computers/main/README.md) | `computers` | `computers-lifecycle`, `computers-viewing` |
| [`libs/computers/viewing`](../../libs/computers/viewing/README.md) | `computers-viewing` | `auth`, `authz`, `conversations`, `event-store`, `events`, `events-computers`, `events-computers-viewing`, `events-definitions`, `events-envelope`, `events-fields`, `events-grants`, `people`, `projections`, `protocol-computers-viewing` |
| [`libs/conversations/main`](../../libs/conversations/main/README.md) | `conversations` | `auth`, `authz`, `event-store`, `events`, `events-agents`, `events-budgets`, `events-conversations`, `events-conversations-prose`, `events-conversations-reports`, `events-conversations-turns`, `events-envelope`, `events-fields`, `isolation`, `memory`, `models`, `models-pricing`, `observability`, `people`, `projections`, `protocol`, `protocol-people-members` |
| [`libs/conversations/turns`](../../libs/conversations/turns/README.md) | `conversations-turns` | `events`, `events-conversations-reports`, `events-envelope` |
| [`libs/event-store/main`](../../libs/event-store/main/README.md) | `event-store` | `events`, `events-conversations`, `events-definitions`, `events-envelope`, `events-tools-catalogue` |
| [`libs/events/agents`](../../libs/events/agents/README.md) | `events-agents` | `events-fields`, `events-models-providers` |
| [`libs/events/budgets`](../../libs/events/budgets/README.md) | `events-budgets` | `events-fields`, `events-models-usage` |
| [`libs/events/computers/main`](../../libs/events/computers/main/README.md) | `events-computers` | `events-fields` |
| [`libs/events/computers/viewing`](../../libs/events/computers/viewing/README.md) | `events-computers-viewing` | `events-definitions`, `events-fields` |
| [`libs/events/connections/main`](../../libs/events/connections/main/README.md) | `events-connections` | None |
| [`libs/events/conversations/main`](../../libs/events/conversations/main/README.md) | `events-conversations` | None |
| [`libs/events/conversations/prose`](../../libs/events/conversations/prose/README.md) | `events-conversations-prose` | `events-fields` |
| [`libs/events/conversations/reports`](../../libs/events/conversations/reports/README.md) | `events-conversations-reports` | `events-conversations-turns`, `events-definitions` |
| [`libs/events/conversations/turns`](../../libs/events/conversations/turns/README.md) | `events-conversations-turns` | `events-conversations-prose`, `events-fields` |
| [`libs/events/decisions`](../../libs/events/decisions/README.md) | `events-decisions` | None |
| [`libs/events/definitions`](../../libs/events/definitions/README.md) | `events-definitions` | None |
| [`libs/events/effects`](../../libs/events/effects/README.md) | `events-effects` | `events-fields`, `events-models-usage` |
| [`libs/events/egress`](../../libs/events/egress/README.md) | `events-egress` | `events-definitions`, `events-envelope`, `events-fields` |
| [`libs/events/envelope`](../../libs/events/envelope/README.md) | `events-envelope` | `events-definitions`, `events-fields` |
| [`libs/events/fields`](../../libs/events/fields/README.md) | `events-fields` | None |
| [`libs/events/grants`](../../libs/events/grants/README.md) | `events-grants` | `events-fields` |
| [`libs/events/main`](../../libs/events/main/README.md) | `events` | `events-agents`, `events-budgets`, `events-computers`, `events-computers-viewing`, `events-connections`, `events-conversations`, `events-conversations-prose`, `events-conversations-reports`, `events-conversations-turns`, `events-decisions`, `events-definitions`, `events-effects`, `events-egress`, `events-envelope`, `events-fields`, `events-grants`, `events-models-providers`, `events-people-membership`, `events-people-ownership`, `events-tools-approvals`, `events-tools-catalogue`, `events-tools-credentials`, `events-tools-gateway`, `events-tools-permissions`, `events-tools-registration` |
| [`libs/events/models/providers`](../../libs/events/models/providers/README.md) | `events-models-providers` | `events-connections`, `events-definitions`, `events-fields` |
| [`libs/events/models/usage`](../../libs/events/models/usage/README.md) | `events-models-usage` | None |
| [`libs/events/people/membership`](../../libs/events/people/membership/README.md) | `events-people-membership` | `events-definitions`, `events-envelope`, `events-fields`, `events-people-ownership` |
| [`libs/events/people/ownership`](../../libs/events/people/ownership/README.md) | `events-people-ownership` | `events-definitions`, `events-fields` |
| [`libs/events/tools/approvals`](../../libs/events/tools/approvals/README.md) | `events-tools-approvals` | `events-fields` |
| [`libs/events/tools/catalogue`](../../libs/events/tools/catalogue/README.md) | `events-tools-catalogue` | `events-fields`, `events-tools-registration` |
| [`libs/events/tools/credentials`](../../libs/events/tools/credentials/README.md) | `events-tools-credentials` | `events-fields` |
| [`libs/events/tools/gateway`](../../libs/events/tools/gateway/README.md) | `events-tools-gateway` | `events-definitions`, `events-fields`, `events-tools-catalogue` |
| [`libs/events/tools/permissions`](../../libs/events/tools/permissions/README.md) | `events-tools-permissions` | `events-fields`, `events-tools-catalogue` |
| [`libs/events/tools/registration`](../../libs/events/tools/registration/README.md) | `events-tools-registration` | `events-egress`, `events-envelope`, `events-fields`, `events-tools-credentials` |
| [`libs/files/main`](../../libs/files/main/README.md) | `files` | `conversations`, `event-store`, `events`, `files-storage`, `files-submission`, `projections` |
| [`libs/files/storage`](../../libs/files/storage/README.md) | `files-storage` | `auth`, `files-submission` |
| [`libs/files/submission`](../../libs/files/submission/README.md) | `files-submission` | `auth`, `conversations`, `event-store`, `events`, `events-agents` |
| [`libs/handlers/main`](../../libs/handlers/main/README.md) | `handlers` | `event-store`, `events`, `events-envelope`, `observability`, `projections` |
| [`libs/isolation/main`](../../libs/isolation/main/README.md) | `isolation` | `auth`, `event-store`, `events`, `events-egress`, `projections` |
| [`libs/memory/changes`](../../libs/memory/changes/README.md) | `memory-changes` | `auth`, `authz`, `conversations`, `event-store`, `events`, `events-budgets`, `events-envelope`, `events-fields`, `handlers`, `isolation`, `memory`, `memory-history`, `memory-recall`, `models`, `models-pricing`, `people`, `projections`, `protocol-memory-changes`, `protocol-memory-save`, `secrets` |
| [`libs/memory/history`](../../libs/memory/history/README.md) | `memory-history` | `conversations`, `event-store`, `events`, `events-conversations-reports`, `events-fields`, `memory`, `projections` |
| [`libs/memory/main`](../../libs/memory/main/README.md) | `memory` | `authz`, `event-store`, `events`, `events-agents`, `events-envelope`, `events-fields`, `events-grants`, `observability`, `people`, `projections` |
| [`libs/memory/recall`](../../libs/memory/recall/README.md) | `memory-recall` | `auth`, `authz`, `conversations`, `event-store`, `events`, `events-agents`, `events-fields`, `isolation`, `memory`, `memory-history`, `models`, `people`, `projections` |
| [`libs/models/decision-audit`](../../libs/models/decision-audit/README.md) | `models-decision-audit` | `event-store`, `events`, `events-decisions`, `events-tools-credentials` |
| [`libs/models/decision-request`](../../libs/models/decision-request/README.md) | `models-decision-request` | `events` |
| [`libs/models/main`](../../libs/models/main/README.md) | `models` | `auth`, `authz`, `budgets-ceilings`, `budgets-choices`, `budgets-pages`, `budgets-replay`, `budgets-reservations`, `budgets-writer`, `conversations-turns`, `event-store`, `events`, `events-agents`, `events-budgets`, `events-computers`, `events-conversations`, `events-conversations-reports`, `events-conversations-turns`, `events-decisions`, `events-definitions`, `events-effects`, `events-egress`, `events-envelope`, `events-fields`, `events-grants`, `events-models-providers`, `events-people-membership`, `events-tools-approvals`, `events-tools-catalogue`, `events-tools-credentials`, `events-tools-gateway`, `events-tools-permissions`, `handlers`, `isolation`, `memory`, `models-decision-audit`, `models-decision-request`, `models-pricing`, `models-spending-cursors`, `observability`, `people`, `projections`, `protocol`, `protocol-models-budgets`, `protocol-models-chat-default`, `protocol-models-providers`, `protocol-models-spending`, `protocol-record-history`, `protocol-tools-approvals`, `protocol-tools-requests`, `secrets`, `tools-dispatch`, `tools-remote` |
| [`libs/models/pricing`](../../libs/models/pricing/README.md) | `models-pricing` | None |
| [`libs/models/spending/cursors`](../../libs/models/spending/cursors/README.md) | `models-spending-cursors` | `events`, `protocol-models-spending` |
| [`libs/observability/main`](../../libs/observability/main/README.md) | `observability` | None |
| [`libs/people/main`](../../libs/people/main/README.md) | `people` | `authz`, `event-store`, `events`, `events-agents`, `events-definitions`, `events-envelope`, `events-fields`, `events-grants`, `events-people-membership`, `events-people-ownership`, `handlers`, `projections`, `protocol-people-groups`, `protocol-people-inventory`, `protocol-people-members`, `protocol-people-removal`, `protocol-record-history` |
| [`libs/projections/main`](../../libs/projections/main/README.md) | `projections` | `event-store`, `events`, `events-agents`, `events-conversations`, `events-definitions`, `events-effects`, `events-egress`, `events-envelope`, `events-fields`, `events-grants`, `events-models-providers`, `events-people-membership`, `events-people-ownership`, `events-tools-catalogue`, `events-tools-credentials`, `events-tools-gateway`, `events-tools-permissions`, `events-tools-registration`, `observability`, `protocol`, `protocol-computers-inventory`, `protocol-people-updates`, `protocol-record-history`, `protocol-status`, `protocol-tools-permissions`, `protocol-tools-register` |
| [`libs/protocol/agents/onboarding`](../../libs/protocol/agents/onboarding/README.md) | `protocol-agents-onboarding` | `protocol-agents-survey` |
| [`libs/protocol/agents/persona`](../../libs/protocol/agents/persona/README.md) | `protocol-agents-persona` | `events-fields`, `protocol-agents-onboarding`, `protocol-agents-survey` |
| [`libs/protocol/agents/shared`](../../libs/protocol/agents/shared/README.md) | `protocol-agents-shared` | `events-agents`, `protocol-computers-inventory`, `protocol-json`, `protocol-record-receipts` |
| [`libs/protocol/agents/survey`](../../libs/protocol/agents/survey/README.md) | `protocol-agents-survey` | `events`, `events-conversations` |
| [`libs/protocol/agents/welcome`](../../libs/protocol/agents/welcome/README.md) | `protocol-agents-welcome` | `events-conversations`, `protocol-agents-onboarding`, `protocol-agents-survey` |
| [`libs/protocol/computers/destinations`](../../libs/protocol/computers/destinations/README.md) | `protocol-computers-destinations` | `events-egress`, `events-fields` |
| [`libs/protocol/computers/inventory`](../../libs/protocol/computers/inventory/README.md) | `protocol-computers-inventory` | None |
| [`libs/protocol/computers/viewing`](../../libs/protocol/computers/viewing/README.md) | `protocol-computers-viewing` | None |
| [`libs/protocol/connection/checks`](../../libs/protocol/connection/checks/README.md) | `protocol-connection-checks` | `protocol-json` |
| [`libs/protocol/conversations/main`](../../libs/protocol/conversations/main/README.md) | `protocol-conversations` | `events`, `events-agents`, `events-conversations`, `events-conversations-turns` |
| [`libs/protocol/identity/sessions`](../../libs/protocol/identity/sessions/README.md) | `protocol-identity-sessions` | None |
| [`libs/protocol/json`](../../libs/protocol/json/README.md) | `protocol-json` | None |
| [`libs/protocol/main`](../../libs/protocol/main/README.md) | `protocol` | `events`, `events-conversations`, `events-conversations-reports`, `events-decisions`, `events-fields`, `events-grants`, `events-models-providers`, `events-people-membership`, `events-tools-catalogue`, `events-tools-gateway`, `protocol-connection-checks`, `protocol-conversations`, `protocol-json`, `protocol-models-budgets`, `protocol-people-updates`, `protocol-record-receipts`, `protocol-tools-access`, `protocol-tools-register` |
| [`libs/protocol/memory/changes`](../../libs/protocol/memory/changes/README.md) | `protocol-memory-changes` | `events`, `events-fields` |
| [`libs/protocol/memory/reads`](../../libs/protocol/memory/reads/README.md) | `protocol-memory-reads` | None |
| [`libs/protocol/memory/receipts`](../../libs/protocol/memory/receipts/README.md) | `protocol-memory-receipts` | None |
| [`libs/protocol/memory/save`](../../libs/protocol/memory/save/README.md) | `protocol-memory-save` | `events`, `events-fields` |
| [`libs/protocol/models/access`](../../libs/protocol/models/access/README.md) | `protocol-models-access` | `events-fields`, `events-grants`, `events-models-providers`, `protocol-record-receipts` |
| [`libs/protocol/models/budgets`](../../libs/protocol/models/budgets/README.md) | `protocol-models-budgets` | `events-budgets`, `events-fields`, `events-people-membership`, `protocol-models-spending` |
| [`libs/protocol/models/chat-default`](../../libs/protocol/models/chat-default/README.md) | `protocol-models-chat-default` | `events-fields`, `events-models-providers`, `protocol-models-providers` |
| [`libs/protocol/models/effects`](../../libs/protocol/models/effects/README.md) | `protocol-models-effects` | `events-effects`, `events-fields`, `protocol-models-spending` |
| [`libs/protocol/models/providers`](../../libs/protocol/models/providers/README.md) | `protocol-models-providers` | `events-models-providers`, `protocol-json`, `protocol-record-receipts` |
| [`libs/protocol/models/spending`](../../libs/protocol/models/spending/README.md) | `protocol-models-spending` | `events-effects` |
| [`libs/protocol/organisation/overview`](../../libs/protocol/organisation/overview/README.md) | `protocol-organisation-overview` | `events-people-membership` |
| [`libs/protocol/people/groups`](../../libs/protocol/people/groups/README.md) | `protocol-people-groups` | `events-fields`, `events-people-membership`, `protocol-record-receipts` |
| [`libs/protocol/people/inventory`](../../libs/protocol/people/inventory/README.md) | `protocol-people-inventory` | `events-grants` |
| [`libs/protocol/people/members`](../../libs/protocol/people/members/README.md) | `protocol-people-members` | `events`, `events-fields`, `events-people-membership`, `protocol-agents-onboarding`, `protocol-people-updates`, `protocol-record-receipts` |
| [`libs/protocol/people/ownership`](../../libs/protocol/people/ownership/README.md) | `protocol-people-ownership` | `events-fields`, `events-people-membership`, `events-people-ownership`, `protocol-record-receipts` |
| [`libs/protocol/people/removal`](../../libs/protocol/people/removal/README.md) | `protocol-people-removal` | `events-fields` |
| [`libs/protocol/people/updates`](../../libs/protocol/people/updates/README.md) | `protocol-people-updates` | `events-people-membership` |
| [`libs/protocol/record/history`](../../libs/protocol/record/history/README.md) | `protocol-record-history` | `events-fields` |
| [`libs/protocol/record/ids`](../../libs/protocol/record/ids/README.md) | `protocol-record-ids` | `events-fields` |
| [`libs/protocol/record/receipts`](../../libs/protocol/record/receipts/README.md) | `protocol-record-receipts` | `events` |
| [`libs/protocol/status`](../../libs/protocol/status/README.md) | `protocol-status` | None |
| [`libs/protocol/tools/access`](../../libs/protocol/tools/access/README.md) | `protocol-tools-access` | `protocol-models-access`, `protocol-record-receipts` |
| [`libs/protocol/tools/approvals`](../../libs/protocol/tools/approvals/README.md) | `protocol-tools-approvals` | `events`, `events-tools-approvals`, `protocol-record-receipts` |
| [`libs/protocol/tools/call-status`](../../libs/protocol/tools/call-status/README.md) | `protocol-tools-call-status` | `events` |
| [`libs/protocol/tools/definitions`](../../libs/protocol/tools/definitions/README.md) | `protocol-tools-definitions` | None |
| [`libs/protocol/tools/installation`](../../libs/protocol/tools/installation/README.md) | `protocol-tools-installation` | None |
| [`libs/protocol/tools/permissions`](../../libs/protocol/tools/permissions/README.md) | `protocol-tools-permissions` | `events-tools-permissions` |
| [`libs/protocol/tools/register`](../../libs/protocol/tools/register/README.md) | `protocol-tools-register` | `protocol-status` |
| [`libs/protocol/tools/requests`](../../libs/protocol/tools/requests/README.md) | `protocol-tools-requests` | `events` |
| [`libs/secrets/main`](../../libs/secrets/main/README.md) | `secrets` | `event-store`, `events`, `events-envelope`, `events-people-membership`, `handlers`, `people`, `projections`, `protocol` |
| [`libs/tools/accounts`](../../libs/tools/accounts/README.md) | `tools-accounts` | `auth`, `authz`, `conversations`, `event-store`, `events`, `events-envelope`, `events-fields`, `handlers`, `isolation`, `models`, `observability`, `people`, `projections`, `protocol`, `secrets`, `tools-catalogue` |
| [`libs/tools/approvals`](../../libs/tools/approvals/README.md) | `tools-approvals` | `event-store`, `events`, `events-decisions`, `events-envelope`, `events-tools-approvals`, `models`, `projections`, `protocol-tools-approvals`, `protocol-tools-call-status` |
| [`libs/tools/catalogue`](../../libs/tools/catalogue/README.md) | `tools-catalogue` | `auth`, `authz`, `conversations`, `event-store`, `events`, `events-definitions`, `events-egress`, `events-envelope`, `events-fields`, `events-grants`, `events-people-membership`, `events-tools-catalogue`, `events-tools-credentials`, `events-tools-gateway`, `events-tools-permissions`, `events-tools-registration`, `handlers`, `isolation`, `models`, `observability`, `people`, `projections`, `protocol`, `protocol-models-access`, `protocol-people-inventory`, `protocol-tools-permissions`, `tools-discovery` |
| [`libs/tools/discovery`](../../libs/tools/discovery/README.md) | `tools-discovery` | `events`, `events-tools-catalogue`, `isolation`, `protocol-json`, `protocol-tools-requests` |
| [`libs/tools/dispatch`](../../libs/tools/dispatch/README.md) | `tools-dispatch` | `events`, `events-fields` |
| [`libs/tools/main`](../../libs/tools/main/README.md) | `tools` | `tools-accounts`, `tools-catalogue` |
| [`libs/tools/remote`](../../libs/tools/remote/README.md) | `tools-remote` | `events`, `protocol-tools-requests`, `secrets` |
| [`tests/fixtures/demo-mcp`](../../tests/fixtures/demo-mcp/README.md) | `demo-mcp` | `events` |

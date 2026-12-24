import { ConversationEventType } from './chat-event-type.ts';

// Named subscriptions from the event catalogue. An implementation is enabled
// only when its host registers it; this does not enable the future reactions.
export const handlerSubscriptions = {
  "check-hosted-image": ["mcp.server_registered", "mcp.image_check_requested"],
  "prepare-gateway-configuration": ["mcp.server_published"],
  "stop-mcp-instance": ["mcp.instance_stop_requested"],
  "cleanup-departure": ["member.removed"],
  "cleanup-connection": ["connection.revoked", "connection.refreshed"],
  "cleanup-memory": ["memory.forgotten", "memory.corrected"],
  "dream-memory": ["memory.maintenance_recorded"],
  "stop-budget-turns": ["budget.ceiling_set", "budget.exhausted"],
  "settle-budget": ["effect.observed", "effect.resolved", "computer.lost"],
  "update-members": [
    "member.invited",
    "member.joined", "silo.owner_bootstrapped",
    "member.role_changed",
    "member.removed", "member.ownership_confirmed",
    "ownership.seeded", "ownership.transferred", "ownership.stepped_down",
  ],
  "update-openfga": [
    "routine.created", "routine.reassigned", "routine.retired",
    "provider.created",
    "member.joined", "silo.owner_bootstrapped",
    "member.role_changed",
    "member.removed", "member.ownership_confirmed",
    "ownership.seeded", "ownership.transferred", "ownership.stepped_down",
    "team.created",
    "team.member_added",
    "team.member_removed",
    "assistant.created",
    ConversationEventType.Created,
    "participant.added",
    "participant.removed",
    "grant.given",
    "grant.revoked",
  ],
  "confirm-ownership": ["ownership.transferred"],
  "seed-ownership": ["silo.owner_bootstrapped"],
  "seed-provider-default": ["provider.verification_recorded", "provider.models_selected"],
  "seed-model-grants": ["member.joined", "silo.owner_bootstrapped", "assistant.created",
    "onboarding.completed"],
  "prepare-personal-key": ["member.joined", "silo.owner_bootstrapped"],
  "complete-welcome": ["onboarding.welcome_answer_recorded"],
  "create-assistant": ["member.joined", "silo.owner_bootstrapped"],
  "claim-computer": ["assistant.created", "computer.lost"],
} as const;
export type HandlerName = keyof typeof handlerSubscriptions;

/** @file Describe one permission request and the services it uses. */
import type { decisionServices, beginRequest } from '../pending-request.infra.ts';

/** Hold the services shared by every request to one listener. */
export type Services = ReturnType<typeof decisionServices>;

/** Hold one request with its start time, audit record and progress. */
export type PendingRequest = ReturnType<typeof beginRequest>;

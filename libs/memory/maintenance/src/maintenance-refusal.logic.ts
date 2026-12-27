/** @file Say why nightly Memory work could not reserve its spending allowance. */
import type { MaintenanceReason } from '@opencrane/events-memory-records';

/** Explain why this night could not reserve its allowance without exposing provider details. */
export class MaintenanceRootRefused extends Error
{
  /** Save only a recognised refusal on the nightly receipt. */
  readonly reason: typeof MaintenanceReason.ProviderUnavailable |
    typeof MaintenanceReason.AccessDenied | typeof MaintenanceReason.AccessUnavailable |
    typeof MaintenanceReason.BudgetUnavailable | typeof MaintenanceReason.PriceUnavailable;

  /** Keep the reason for the refusal on the saved nightly receipt. */
  constructor(reason: MaintenanceRootRefused['reason'], options?: ErrorOptions)
  {
    super('Maintenance root refused', options);
    this.reason = reason;
  }
}

import type { IntegrationRow } from '@opencrane/protocol';

/** Move focus to the refusal after protected details disappear. */
export function focusAccessHeading(): void {
  globalThis.document.getElementById('integration-access-heading')?.focus();
}

/** Return focus to the permanent button when a retry action disappears. */
export function focusHeaderRefresh(): void {
  globalThis.document.getElementById('integration-refresh')?.focus();
}

/** Choose the registered server named by this page. */
export function findIntegrationRow(
  rows: readonly IntegrationRow[],
  serverId: string,
): IntegrationRow | undefined {
  for (const row of rows) {
    if (row.serverId === serverId) {
      return row;
    }
  }
  return undefined;
}

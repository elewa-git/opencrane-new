/** @file Restore keyboard focus after an integration refresh or a change of access. */

/** Move focus to the refusal after protected details disappear. */
export function focusAccessHeading(): void {
  globalThis.document.getElementById('integration-access-heading')?.focus();
}

/** Return focus to the permanent button when a retry action disappears. */
export function focusHeaderRefresh(): void {
  globalThis.document.getElementById('integration-refresh')?.focus();
}

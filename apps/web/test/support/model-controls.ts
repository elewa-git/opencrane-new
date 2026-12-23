export { fixtureElement } from './fixture-element';

/** Match the visible label even when the button contains an icon. */
export function findButton(element: HTMLElement, label: string): HTMLButtonElement | undefined {
  /** Ignore surrounding space in the rendered template. */
  function hasLabel(button: HTMLButtonElement): boolean {
    return button.textContent?.trim() === label;
  }
  const buttons = Array.from(element.querySelectorAll('button'));
  return buttons.find(hasLabel);
}

/** Report a missing action with the label the member would look for. */
export function requiredButton(element: HTMLElement, label: string): HTMLButtonElement {
  const button = findButton(element, label);
  if (!button) {
    throw new Error(`Missing button: ${label}`);
  }
  return button;
}

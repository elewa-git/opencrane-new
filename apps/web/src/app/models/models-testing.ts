export { fixtureElement } from '../../../test/support/fixture-element';

export function findButton(element: HTMLElement, label: string): HTMLButtonElement | undefined {
  function hasLabel(button: HTMLButtonElement): boolean {
    return button.textContent?.trim() === label;
  }
  const buttons = Array.from(element.querySelectorAll('button'));
  return buttons.find(hasLabel);
}

export function requiredButton(element: HTMLElement, label: string): HTMLButtonElement {
  const button = findButton(element, label);
  if (!button) {
    throw new Error(`Missing button: ${label}`);
  }
  return button;
}

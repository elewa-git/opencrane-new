import { expect, vi } from 'vitest';

/** Reflect an open drawer in the test DOM without requiring browser support. */
function showModal(this: HTMLDialogElement): void
{
  this.setAttribute('open', '');
}

/** Preserve the existing tests that hide a drawer without dispatching an event. */
function hideDialog(this: HTMLDialogElement): void
{
  this.removeAttribute('open');
}

/** Notify drawers that listen for the native close event. */
function closeModal(this: HTMLDialogElement): void
{
  hideDialog.call(this);
  this.dispatchEvent(new Event('close'));
}

/** Remove a temporary method if the original browser did not provide it. */
function restoreMethod(prototype: HTMLDialogElement, name: 'showModal' | 'close',
  descriptor: PropertyDescriptor | undefined): void
{
  if (descriptor)
  {
    Object.defineProperty(prototype, name, descriptor);
  }
  else
  {
    Reflect.deleteProperty(prototype, name);
  }
}

/** Let tests replace the same writable browser methods between suites. */
function installDialog(close: typeof closeModal): void
{
  const methods = {
    showModal: { configurable: true, writable: true, value: showModal },
    close: { configurable: true, writable: true, value: close },
  };
  Object.defineProperties(HTMLDialogElement.prototype, methods);
}

/** Hide the drawer without sending another close event to the component. */
export function installQuietDialog(): void
{
  installDialog(hideDialog);
}

/** Check that a later suite can replace each method and restore the same function. */
export function replacesAndRestoresDialogMethod(method: 'showModal' | 'close'): void
{
  const prototype = HTMLDialogElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, method);
  const replacement = vi.fn<() => void>();
  const updates = { [method]: replacement };
  try
  {
    Object.assign(prototype, updates);
    const dialog = document.createElement('dialog');
    dialog[method]();
    expect(replacement).toHaveBeenCalledOnce();
  }
  finally
  {
    restoreMethod(prototype, method, descriptor);
  }
  const restored = Object.getOwnPropertyDescriptor(prototype, method);
  expect(restored).toStrictEqual(descriptor);
}

/** Keep the original descriptors to restore even methods absent from the host. */
export function dialogFixture()
{
  const prototype = HTMLDialogElement.prototype;
  let showDescriptor: PropertyDescriptor | undefined;
  let closeDescriptor: PropertyDescriptor | undefined;

  function install(): void
  {
    // Restore the host's methods after each test because Angular can reuse the DOM.
    showDescriptor = Object.getOwnPropertyDescriptor(prototype, 'showModal');
    closeDescriptor = Object.getOwnPropertyDescriptor(prototype, 'close');
    installDialog(closeModal);
  }

  function restore(): void
  {
    restoreMethod(prototype, 'showModal', showDescriptor);
    restoreMethod(prototype, 'close', closeDescriptor);
  }

  return { install, restore };
}

export { showModal as openPanelDialog, closeModal as closePanelDialog };

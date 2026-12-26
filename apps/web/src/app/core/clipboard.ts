/** Request a clipboard write only after the person presses a copy button. */
export function writeClipboardText(value: string): Promise<void>
{
  return navigator.clipboard.writeText(value);
}

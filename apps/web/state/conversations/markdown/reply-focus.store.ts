/** @file Remember where to return keyboard focus when a private reply disappears. */

/** Return focus to the transcript only if the reply held it when the reply closed. */
export class ReplyFocusStore
{
  private readonly host: HTMLElement;
  private transcript: HTMLElement | null = null;

  /** Use the reply element to distinguish its controls from the rest of the chat. */
  constructor(host: HTMLElement)
  {
    this.host = host;
  }

  /** Save the parent before Angular can detach the focused control. */
  remember(privateReply: boolean): void
  {
    if (privateReply)
      this.transcript = this.host.closest<HTMLElement>('.transcript');
  }

  /** Defer the check so removal of the focused control can restore focus first. */
  forget(): void
  {
    queueMicrotask(this.checkFocus.bind(this));
  }

  /** Leave the next focused control alone if the member has moved on. */
  private checkFocus(): void
  {
    if (!this.host.contains(document.activeElement))
      this.transcript = null;
  }

  /** Release the remembered parent as the reply closes. */
  restore(): void
  {
    this.transcript?.focus();
    this.transcript = null;
  }
}

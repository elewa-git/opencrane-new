/** @file Describe the part of a chat fixture required to enter a message. */
import type { ChangeDetectorRef } from '@angular/core';

/** Allow a test to type into an open workspace and render the resulting draft. */
export interface WorkspaceMessageCapture
{
  /** Find the message field inside this workspace only. */
  root: HTMLElement;
  /** Apply the input event before checking a draft. */
  fixture: Pick<ChangeDetectorRef, 'detectChanges'>;
}

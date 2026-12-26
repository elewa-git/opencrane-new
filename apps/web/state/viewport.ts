/** @file Use the same phone width and page visibility checks throughout the browser app. */

/** Match the widest phone layout in the shared shell and conversation styles, in CSS pixels. */
export const phoneMaxWidth = 700;

const visiblePage: DocumentVisibilityState = 'visible';

/** Let a conversation mark messages as read only while the page is visible. */
export function pageIsVisible(): boolean
{
  return document.visibilityState === visiblePage;
}

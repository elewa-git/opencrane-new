/** @file Describe the formatting the conversation can display for an assistant reply. */

/** Represent one part of a line, such as a link or a piece of plain text. */
export interface InlinePart {
  /** Select the formatting to use for this part of the message. */
  kind: 'text' | 'code' | 'bold' | 'italic' | 'link' | 'workspace-file'
    | 'workspace-image' | 'citation' | 'app-link';
  /** Keep the original text available when a rich display is unavailable. */
  text: string;
  /** Provide the validated destination of a link. */
  href?: string;
  /** Describe formatting nested inside an inline span. */
  children?: InlinePart[];
}

/** Describe a section that the conversation can render as text or code. */
export interface MarkdownBlock {
  /** Select the formatting to use for this part of the message. */
  kind: 'paragraph' | 'heading' | 'quote' | 'ul' | 'ol' | 'code' | 'a2ui';
  /** Keep the original text available when a rich display is unavailable. */
  text: string;
  /** Keep line boundaries when a list or quote contains several lines. */
  lines: InlinePart[][];
  /** Choose the heading size for a heading block. */
  level: number;
  /** Remember the first number in an ordered list. */
  start: number;
  /** Identify a recognised code sample or diagram. */
  language: string;
  /** Render a diagram only after the reply has closed the code block. */
  closed: boolean;
}

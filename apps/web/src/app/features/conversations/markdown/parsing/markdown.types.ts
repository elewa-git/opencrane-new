/** @file Describe the formatting the conversation can display for an assistant reply. */

/** Select the treatment of one part of a formatted line. */
export const InlineKind = {
  /** Display ordinary text and leave unsupported links inactive. */
  Text: 'text',
  /** Display an inline sample without interpreting its contents. */
  Code: 'code',
  /** Emphasise a span with bold text. */
  Bold: 'bold',
  /** Emphasise a span with italics. */
  Italic: 'italic',
  /** Open a supported web or email link outside the conversation. */
  Link: 'link',
  /** Offer a preview if the conversation has a matching shared file. */
  WorkspaceFile: 'workspace-file',
  /** Display a picture only when its file has been shared here. */
  WorkspaceImage: 'workspace-image',
  /** Ask the transcript to show the cited source. */
  Citation: 'citation',
  /** Keep a link to this site inside the current application. */
  AppLink: 'app-link',
} as const;

/** Tell the transcript which kind of block the parser recognised. */
export const BlockKind = {
  /** Preserve line breaks in the message text. */
  Paragraph: 'paragraph',
  /** Display the heading at the level marked in the source. */
  Heading: 'heading',
  /** Group consecutive quotation lines. */
  Quote: 'quote',
  /** Display an unordered list. */
  Bullets: 'ul',
  /** Number the items from the first marker in the list. */
  NumberedList: 'ol',
  /** Keep a code sample intact, including any diagram source. */
  Code: 'code',
  /** Reserve space for a proposed interface without running it. */
  Interactive: 'a2ui',
} as const;

/** Recognise Mermaid instructions without treating other samples as diagrams. */
export const mermaidLanguage = 'mermaid';

/** Represent one part of a line, such as a link or a piece of plain text. */
export interface InlinePart
{
  /** Select the formatting to use for this part of the message. */
  kind: typeof InlineKind[keyof typeof InlineKind];
  /** Keep the original text available when a rich display is unavailable. */
  text: string;
  /** Provide the validated destination of a link. */
  href?: string;
  /** Describe formatting nested inside an inline span. */
  children?: InlinePart[];
}

/** Describe a section that the conversation can render as text or code. */
export interface MarkdownBlock
{
  /** Select the formatting to use for this part of the message. */
  kind: typeof BlockKind[keyof typeof BlockKind];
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

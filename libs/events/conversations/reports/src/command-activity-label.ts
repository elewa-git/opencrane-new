/** @file Limit saved command activity to descriptions that never include arguments. */

/** Reviewed phrases the Computer may send to a conversation instead of command text. */
export const CommandLabel = {
  /** Use when the program or its arguments do not identify a reviewed operation. */
  Generic: 'Ran a command',
  /** Describe a directory listing without revealing file names. */
  ListedFiles: 'Listed files',
  /** Report a search without exposing its query or scope. */
  SearchedFiles: 'Searched files',
  /** Report reading a PDF without including its location. */
  ReadPdf: 'Read a PDF',
  /** Describe a Python script without its name or parameters. */
  RanPython: 'Ran a Python script',
  /** Report rendering a diagram without including the diagram source. */
  DrewDiagram: 'Drew a diagram',
  /** Report an installation without listing the packages. */
  InstalledPackage: 'Installed a package',
} as const;

/** Keep the event schema's accepted values in their original order. */
export const commandActivityLabels = [
  CommandLabel.Generic, CommandLabel.ListedFiles, CommandLabel.SearchedFiles, CommandLabel.ReadPdf,
  CommandLabel.RanPython, CommandLabel.DrewDiagram, CommandLabel.InstalledPackage,
] as const;

/** A description safe to store in the journal and show in a conversation. */
export type CommandActivityLabel = (typeof commandActivityLabels)[number];

const allowedLabels = new Set<string>(commandActivityLabels);

/** Reject unreviewed descriptions when reading a saved command report. */
export function isCommandActivityLabel<Value>(value: Value): value is Value & CommandActivityLabel
{
  return typeof value === 'string' && allowedLabels.has(value);
}

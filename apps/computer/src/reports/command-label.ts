/** @file Choose a short activity label for a command without exposing its arguments. */

import { CommandLabel } from '@opencrane/events-conversations-reports/command-labels';
import type { CommandActivityLabel } from '@opencrane/events-conversations-reports/command-labels';

/** Identify a package installation in both the activity label and the masked preview. */
export const installSubcommand = 'install';

const directLabels = new Map<string, CommandActivityLabel>([
  ['ls', CommandLabel.ListedFiles],
  ['rg', CommandLabel.SearchedFiles],
  ['grep', CommandLabel.SearchedFiles],
  ['find', CommandLabel.SearchedFiles],
  ['pdfinfo', CommandLabel.ReadPdf],
  ['pdftotext', CommandLabel.ReadPdf],
  ['dot', CommandLabel.DrewDiagram],
  ['mmdc', CommandLabel.DrewDiagram],
]);
const pythonPrograms = new Set(['python', 'python3']);
const packagePrograms = new Set(['npm', 'pip', 'pip3']);
const informationFlags = new Set(['--help', '--version', '-h', '-V']);
const dryRunFlag = '--dry-run';
const pythonExtension = '.py';

/** Recognise commands that only request help or version information. */
function hasInformationFlag(words: string[]): boolean
{
  for (const word of words) {
    if (informationFlags.has(word))
      return true;
  }
  return false;
}

/** Describe only reviewed commands. Never copy arguments, tokens or shell code into the label. */
export function commandActivityLabel(command: string): CommandActivityLabel
{
  if (/[;&|`$<>\r\n]/u.test(command))
    return CommandLabel.Generic;

  const trimmed = command.trim();
  const words = trimmed.split(/\s+/u);
  const program = words[0];
  const firstArgument = words[1];
  if (!program || hasInformationFlag(words))
    return CommandLabel.Generic;

  const directLabel = directLabels.get(program);
  if (directLabel)
    return directLabel;
  if (pythonPrograms.has(program) && firstArgument
    && !firstArgument.startsWith('-') && firstArgument.endsWith(pythonExtension)) {
    return CommandLabel.RanPython;
  }
  if (packagePrograms.has(program) && firstArgument === installSubcommand
    && !words.includes(dryRunFlag)) {
    return CommandLabel.InstalledPackage;
  }
  return CommandLabel.Generic;
}

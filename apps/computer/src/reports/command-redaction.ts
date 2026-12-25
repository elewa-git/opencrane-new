/** @file Prepare a safe command preview before reporting terminal activity outside the computer. */

import { lintSource } from '@secretlint/core';
import { creator as recommendedRules } from '@secretlint/secretlint-rule-preset-recommend';

import { installSubcommand } from './command-label.ts';

/** Track the closing quote expected while reading a simple argument. */
const Quote = {
  /** A single quote ends the current literal argument. */
  Single: 'single',
  /** A double quote ends the current quoted argument. */
  Double: 'double',
} as const;

type Quoting = (typeof Quote)[keyof typeof Quote] | null;

/** Identify shell characters that change how a word is parsed. */
const Shell = {
  /** Separate unquoted words with a space or horizontal tab only. */
  Space: ' ',
  /** Accept a tab as the second permitted word separator. */
  Tab: '\t',
  /** Start or finish a single-quoted section. */
  SingleQuote: "'",
  /** Start or finish a double-quoted section. */
  DoubleQuote: '"',
  /** Withhold an unquoted group instead of interpreting shell expressions. */
  OpenGroup: '(',
  /** Reject the end of a group outside quotes too. */
  CloseGroup: ')',
} as const;

const hidden = '•••';
const maximumCommandLength = 16_384;
const highEntropyThreshold = 3.5;
const plainText = 'text';
const maximumPreviewTokens = 1024;
const knownPrograms = new Set([
  'cat', 'curl', 'dot', 'echo', 'env', 'find', 'git', 'grep', 'ls', 'mmdc', 'npm',
  'pdftotext', 'pdfinfo', 'pip', 'pip3', 'python', 'python3', 'rg', 'wget',
]);
const reviewedSubcommands = new Map<string, readonly (readonly string[])[]>([
  ['git', [['clone'], ['status'], ['log']]],
  ['npm', [[installSubcommand], ['run'], ['test']]],
  ['pip', [[installSubcommand]]],
  ['pip3', [[installSubcommand]]],
]);
const assignmentName = /^[A-Za-z_][A-Za-z_0-9]*=/u;
const unsafeShellSyntax = /[;&|<>$`\\]/u;
const whitespace = /\s/u;
const ruleConfig = {
  rules: [{ id: '@secretlint/secretlint-rule-preset-recommend', rule: recommendedRules }],
};

/** Accept only the shell separators that cannot hide additional arguments. */
function isSeparator(character: string): boolean
{
  return character === Shell.Space || character === Shell.Tab;
}

/** Reject syntax the simple command parser cannot safely interpret. */
function hasUnsupportedSyntax(command: string): boolean
{
  if (!command || command.length > maximumCommandLength || unsafeShellSyntax.test(command))
    return true;

  // Accept only spaces and tabs as separators. Other whitespace and control
  // characters may form a single private shell argument or change its meaning.
  for (const character of command) {
    if (isSeparator(character))
      continue;
    if (whitespace.test(character))
      return true;
    const characterCode = character.charCodeAt(0);
    if (characterCode < 0x20)
      return true;
    if (characterCode >= 0x7f && characterCode <= 0x9f)
      return true;
  }
  return false;
}

/** Finish a command only if the supplied words are complete. */
function completeWords(
  words: string[],
  lastWord: string,
  lastWordStarted: boolean,
  quote: Quoting,
): string[] | null
{
  if (quote !== null)
    return null;
  if (lastWordStarted)
    words.push(lastWord);
  if (words.length === 0)
    return null;
  return words;
}

/** Read simple arguments without invoking a shell. */
function parseSimpleWords(command: string): string[] | null
{
  if (hasUnsupportedSyntax(command))
    return null;

  const words: string[] = [];
  let word = '';
  let quote: Quoting = null;
  let started = false;

  for (const character of command) {
    if (quote === Quote.Single && character === Shell.SingleQuote) {
      quote = null;
      continue;
    }
    if (quote === Quote.Double && character === Shell.DoubleQuote) {
      quote = null;
      continue;
    }
    if (quote !== null) {
      word += character;
      continue;
    }
    if (character === Shell.OpenGroup || character === Shell.CloseGroup)
      return null;
    if (character === Shell.SingleQuote) {
      quote = Quote.Single;
      started = true;
      continue;
    }
    if (character === Shell.DoubleQuote) {
      quote = Quote.Double;
      started = true;
      continue;
    }
    if (isSeparator(character)) {
      if (started)
        words.push(word);
      word = '';
      started = false;
      continue;
    }
    word += character;
    started = true;
  }

  return completeWords(words, word, started, quote);
}

/** Find the recognised command prefix before masking its arguments. */
function matchingSubcommandLength(program: string, argumentsAfterProgram: string[]): number
{
  const allowedSequences = reviewedSubcommands.get(program) ?? [];
  let longestMatch = 0;

  for (const sequence of allowedSequences) {
    if (sequence.length <= longestMatch)
      continue;

    let matches = true;
    for (let index = 0; index < sequence.length; index += 1) {
      if (argumentsAfterProgram[index] !== sequence[index]) {
        matches = false;
        break;
      }
    }
    if (matches)
      longestMatch = sequence.length;
  }

  return longestMatch;
}

/** Keep the permitted command shape and hide sensitive arguments. */
function maskArguments(words: string[]): string | null
{
  let programIndex = 0;
  while (programIndex < words.length) {
    const word = words[programIndex];
    if (!word || !assignmentName.test(word))
      break;
    programIndex += 1;
  }

  const program = words[programIndex];
  if (!program || !knownPrograms.has(program))
    return null;
  if (programIndex >= maximumPreviewTokens)
    return null;

  const argumentsAfterProgram = words.slice(programIndex + 1);
  const subcommandLength = matchingSubcommandLength(program, argumentsAfterProgram);
  const masked: string[] = [];
  for (let index = 0; index < programIndex; index += 1) {
    masked.push(hidden);
  }
  masked.push(program);

  for (const [index, word] of argumentsAfterProgram.entries()) {
    if (word.startsWith('#'))
      return null;

    if (index < subcommandLength) {
      masked.push(word);
      continue;
    }

    masked.push(hidden);
  }

  if (masked.length > maximumPreviewTokens) {
    const visibleTokens = masked.slice(0, maximumPreviewTokens);
    visibleTokens.push('…');
    return visibleTokens.join(Shell.Space);
  }
  return masked.join(Shell.Space);
}

/** Check each word for text that resembles a secret. */
function hasHighEntropyWord(command: string): boolean
{
  const visibleWords = command.split(Shell.Space);
  for (const visibleWord of visibleWords) {
    const candidates = visibleWord.match(/[A-Za-z0-9_+/=-]{20,}/gu) ?? [];
    for (const candidate of candidates) {
      if (hasHighEntropy(candidate))
        return true;
    }
  }
  return false;
}

/** Detect unusually varied values that should stay private. */
function hasHighEntropy(word: string): boolean
{
  const counts = new Map<string, number>();
  for (const character of word) {
    const count = counts.get(character) ?? 0;
    counts.set(character, count + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const frequency = count / word.length;
    entropy -= frequency * Math.log2(frequency);
  }
  return entropy >= highEntropyThreshold;
}

/** Run the configured secret checks on the prospective preview. */
async function passesRuleScan(command: string): Promise<boolean>
{
  const source = { content: command, contentType: plainText, filePath: 'command.txt' } as const;
  const options = { config: ruleConfig, noPhysicFilePath: true, maskSecrets: true };
  const result = await lintSource({ source, options });
  return result.messages.length === 0;
}

// Show only reviewed command words. Scan that small result once more before
// it can leave the computer.
/** Return a reviewed command shape or withhold the preview when a check fails. */
export async function redactCommand(command: string): Promise<string | null>
{
  const words = parseSimpleWords(command);
  if (!words)
    return null;
  const masked = maskArguments(words);
  if (!masked)
    return null;
  try {
    if (!await passesRuleScan(masked))
      return null;
  } catch {
    return null;
  }
  if (hasHighEntropyWord(masked))
    return null;
  return masked;
}

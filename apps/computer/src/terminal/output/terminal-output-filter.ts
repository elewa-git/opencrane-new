/**
 * @file Filter sensitive terminal text and control sequences before sending output to the desktop.
 */

/** Retain the parser state when a terminal control sequence crosses output chunks. */
const Marker = {
  /** Match visible text against the private key delimiters. */
  Text: 'text',
  /** Inspect the next character to identify the escape sequence. */
  Escape: 'escape',
  /** Skip formatting parameters until the final byte of the control sequence. */
  ControlSequence: 'control',
  /** Skip an operating system command (OSC), such as a window title, until its terminator. */
  OscString: 'osc',
  /** Check whether the escape inside a command starts its two-character terminator. */
  CommandEscape: 'oscEscape',
} as const;

type MarkerState = (typeof Marker)[keyof typeof Marker];

/** Recognise both single-character controls and their escape-prefixed equivalents. */
const TerminalCode = {
  /** End an operating system command with the bell character. */
  Bell: '\u0007',
  /** End a control string with the single-character terminator. */
  StringTerminator: '\u009c',
  /** Begin a two-character control. */
  Escape: '\u001b',
  /** Complete a string terminator after an escape. */
  TerminatorSuffix: '\\',
  /** Begin a control sequence with the single-character introducer. */
  ControlSequence: '\u009b',
  /** Begin a control sequence after an escape. */
  ControlSuffix: '[',
  /** Begin an operating system command with the single-character introducer. */
  OscString: '\u009d',
  /** Begin an operating system command after an escape. */
  CommandSuffix: ']',
  /** Ignore cursor returns when matching a private key delimiter. */
  CarriageReturn: '\r',
  /** Ignore cursor movement over the preceding character when matching a delimiter. */
  Backspace: '\b',
  /** Finish a line only when all its output is available for masking. */
  LineFeed: '\n',
} as const;

/** A control sequence ends on a byte in the inclusive range from @ to ~. */
const firstControlFinal = 0x40;
const lastControlFinal = 0x7e;
const keyBlockStart = 'BEGIN';
const markerTailLength = 80;
const emptyField = '';
const hidden = '[hidden]';
// Keep our notice intact when another filter checks an already hidden snapshot.
const hiddenMarker = literalPattern(hidden);
const maximumLineLength = 4096;
const literalAssignment = /\b([A-Za-z_][A-Za-z0-9_]*)=(?:'([^']*)'|"([^"$`\\]*)"|([^\s'"$`\\;|&<>()]+))/gu;
const secretName = /secret|token|password|credential|key/iu;
const providerPrefixes = [
  'sk-(?:proj-|svcacct-|ant-api\\d+-)?', 'gh[pousr]_', 'github_pat_', 'AIza',
  'xox[baprs]-', '[sr]k_(?:live|test)_', 'gsk_', 'hf_', 'r8_', 'pplx-',
];
const providerPrefix = providerPrefixes.join('|');
const providerValue = `(?:${providerPrefix})[A-Za-z0-9_-]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}`;
// Match token boundaries so ordinary names such as mask-terminal stay readable.
const providerKey = new RegExp(`(?<![A-Za-z0-9_])(?:${providerValue})`, 'gu');
const bearerToken = /\bbearer[ \t]+[A-Za-z0-9._~+/-]+=*/giu;
const jwt = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/gu;
const privateKeyMarker = /-----(BEGIN|END) (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/gu;

/** Recognise output that cannot safely be shown as text. */
function hasBinaryData(line: string): boolean
{
  // Allow a final carriage return for Windows line endings; hide one inside a line.
  let checked = line;
  if (checked.endsWith(TerminalCode.CarriageReturn)) {
    checked = checked.slice(0, -1);
  }
  for (const character of checked) {
    const code = character.charCodeAt(0);
    if ((code < 32 && code !== 9) || (code >= 127 && code <= 159)
      || code === 0xfffd) {
      return true;
    }
  }
  return false;
}

/** Check for terminal control characters that can obscure a marker. */
function hasMarkerControl(text: string): boolean
{
  return text.includes(TerminalCode.Escape) || text.includes(TerminalCode.CarriageReturn)
    || text.includes(TerminalCode.Backspace)
    || text.includes(TerminalCode.ControlSequence) || text.includes(TerminalCode.OscString);
}

/** Match longer secret values before any of their prefixes. */
function longestFirst(left: string, right: string): number
{
  return right.length - left.length;
}

/** Select the process environment used to recognise sensitive output. */
function terminalSecretEnvironment(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv
{
  const secrets: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(environment)) {
    if (secretName.test(name) && value) {
      secrets[name] = value;
    }
  }
  return secrets;
}

/** Collect the parts of a value that might appear separately in output. */
function addSecretParts(secrets: Set<string>, value: string): void
{
  // Hide each part of a multiline value before any of its lines can be published.
  const parts = value.split(/\r?\n/u);
  for (const part of parts) {
    if (part) {
      secrets.add(part);
    }
  }
}

/** Collect values from the environment and command that need masking. */
function environmentSecrets(environment: NodeJS.ProcessEnv, command: string): string[]
{
  const secrets = new Set<string>();
  const secretEnvironment = terminalSecretEnvironment(environment);
  for (const value of Object.values(secretEnvironment)) {
    if (value) {
      addSecretParts(secrets, value);
    }
  }
  // Include literal secret assignments known before a shell starts, without evaluating shell code.
  for (const assignment of command.matchAll(literalAssignment)) {
    const name = assignment[1] ?? emptyField;
    if (secretName.test(name)) {
      const value = assignment[2] ?? assignment[3] ?? assignment[4] ?? emptyField;
      addSecretParts(secrets, value);
    }
  }
  const values = Array.from(secrets);
  values.sort(longestFirst);
  return values;
}

/** Match the literal value without interpreting its characters as a pattern. */
function literalPattern(secret: string): RegExp
{
  const escaped = secret.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  return new RegExp(escaped, 'gu');
}

/** Find character ranges that match known secrets. */
function hiddenCharacters(line: string, patterns: RegExp[]): boolean[]
{
  const characters = new Array<boolean>(line.length);
  characters.fill(false);
  for (const pattern of patterns) {
    for (const match of line.matchAll(pattern)) {
      const end = match.index + match[0].length;
      characters.fill(true, match.index, end);
    }
  }
  return characters;
}

/** Replace hidden ranges while keeping the remaining text readable. */
function maskCharacters(line: string, characters: boolean[]): string
{
  let output = '';
  let masking = false;
  for (let index = 0; index < line.length; index++) {
    if (characters[index]) {
      if (!masking) {
        output += hidden;
      }
      masking = true;
    } else {
      output += line[index];
      masking = false;
    }
  }
  return output;
}

class TerminalOutputFilter
{
  private pending = '';
  private longLine = false;
  private privateKey = false;
  // Keep the closing line hidden after the private block ends.
  private linePrivateKey = false;
  private markerTail = '';
  private markerState: MarkerState = Marker.Text;
  private readonly secrets: string[];
  private readonly credentialPatterns: RegExp[];

  /** Prepare patterns for the values private to this command. */
  constructor(secrets: string[])
  {
    this.secrets = secrets;
    const literals = secrets.map(literalPattern);
    // Find whole tokens before hiding any parts, so replacing a prefix cannot expose the rest.
    this.credentialPatterns = [hiddenMarker, bearerToken, jwt, providerKey, ...literals];
  }

  /** Filter a complete line of terminal text. */
  private mask(line: string): string
  {
    if (this.linePrivateKey) {
      return hidden;
    }
    if (this.longLine) {
      return '[Long line hidden]';
    }
    if (hasBinaryData(line)) {
      return '[Binary output hidden]';
    }
    // Find all matches in the original text before inserting hidden markers.
    const characters = hiddenCharacters(line, this.credentialPatterns);
    return maskCharacters(line, characters);
  }

  /** Track operating system control sequences across output chunks. */
  private oscControl(character: string): void
  {
    if (character === TerminalCode.Bell
      || character === TerminalCode.StringTerminator
      || (this.markerState === Marker.CommandEscape && character === TerminalCode.TerminatorSuffix)) {
      this.markerState = Marker.Text;
    } else if (character === TerminalCode.Escape) {
      this.markerState = Marker.CommandEscape;
    } else {
      this.markerState = Marker.OscString;
    }
  }

  /** Consume characters belonging to an active marker control sequence. */
  private markerControl(character: string): boolean
  {
    if (this.markerState === Marker.OscString
      || this.markerState === Marker.CommandEscape) {
      this.oscControl(character);
      return true;
    }
    if (this.markerState === Marker.Escape) {
      this.markerState = Marker.Text;
      if (character === TerminalCode.ControlSuffix) {
        this.markerState = Marker.ControlSequence;
      } else if (character === TerminalCode.CommandSuffix) {
        this.markerState = Marker.OscString;
      }
      return true;
    }
    if (this.markerState === Marker.ControlSequence) {
      const code = character.charCodeAt(0);
      if (code >= firstControlFinal && code <= lastControlFinal) {
        this.markerState = Marker.Text;
      }
      return true;
    }
    return this.startMarkerControl(character);
  }

  /** Recognise the start of a control sequence inside a marker. */
  private startMarkerControl(character: string): boolean
  {
    if (character === TerminalCode.Escape) {
      this.markerState = Marker.Escape;
      return true;
    }
    if (character === TerminalCode.ControlSequence) {
      this.markerState = Marker.ControlSequence;
      return true;
    }
    if (character === TerminalCode.OscString) {
      this.markerState = Marker.OscString;
      return true;
    }
    return character === TerminalCode.CarriageReturn || character === TerminalCode.Backspace;
  }

  /** Extract comparable marker text without display controls. */
  private markerText(part: string): string
  {
    // Keep ordinary chunks as strings; copying every character can exhaust the computer's memory.
    if (this.markerState === Marker.Text && !hasMarkerControl(part)) {
      return this.markerTail + part;
    }
    let text = this.markerTail;
    let start = 0;
    for (let index = 0; index < part.length; index++) {
      if (this.markerControl(part[index]!)) {
        const visible = part.slice(start, index);
        text += visible;
        start = index + 1;
      }
    }
    const remaining = part.slice(start);
    return text + remaining;
  }

  /** Track private key boundaries even when a marker crosses a chunk. */
  private checkPrivateKey(part: string): void
  {
    // Keep colour-code state across chunks without keeping their bytes in the saved marker.
    const text = this.markerText(part);
    const markers = text.matchAll(privateKeyMarker);
    for (const marker of markers) {
      this.privateKey = marker[1] === keyBlockStart;
      if (this.privateKey) {
        this.linePrivateKey = true;
      }
    }
    // Keep plain text so colour codes cannot use up the saved space for a split marker.
    this.markerTail = text.slice(-markerTailLength);
  }

  /** Filter a complete snapshot of command output. */
  maskSnapshot(text: string): string
  {
    const filter = new TerminalOutputFilter(this.secrets);
    return filter.append(text, true);
  }

  /** Filter incremental output while retaining an unfinished line for the next chunk. */
  append(text: string, complete = false): string
  {
    const parts = text.split(TerminalCode.LineFeed);
    let output = '';
    for (const [index, part] of parts.entries()) {
      this.checkPrivateKey(part);
      if (!this.longLine) {
        this.pending += part;
        if (this.pending.length > maximumLineLength) {
          this.pending = this.pending.slice(0, maximumLineLength);
          this.longLine = true;
        }
      }
      if (index < parts.length - 1 || complete) {
        output += this.mask(this.pending);
        if (index < parts.length - 1) {
          output += TerminalCode.LineFeed;
        }
        this.pending = '';
        this.longLine = false;
        this.markerTail = '';
        this.markerState = Marker.Text;
        this.linePrivateKey = this.privateKey;
      }
    }
    // Hold an unfinished line so a key split across chunks never appears briefly on screen.
    return output;
  }
}

/** Build a filter for the current command and its environment. */
export function terminalOutputFilter(environment: NodeJS.ProcessEnv = process.env, command = emptyField)
{
  const secrets = environmentSecrets(environment, command);
  return new TerminalOutputFilter(secrets);
}

/** Mask a complete piece of terminal output before displaying it. */
export function maskTerminalOutput(text: string, environment: NodeJS.ProcessEnv = process.env)
{
  const filter = terminalOutputFilter(environment);
  return filter.append(text, true);
}

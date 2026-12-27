/** @file Check the syntax of diagrams in human guides without rendering them. */
import { basename } from 'node:path/posix';

import MarkdownIt from 'markdown-it';

const markdown = new MarkdownIt({ html: true });
let parser;

/** Use Markdown's nesting and fence rules to distinguish live examples from quoted source. */
export function readMarkdown(text)
{
  return markdown.parse(text, {});
}

/**
 * Mermaid's sanitiser binds to a browser window during import, even in parse-only mode.
 * Supply an empty document with scripts and resource loading disabled by jsdom's defaults.
 * Restore the Node environment before parsing any diagrams.
 */
async function loadMermaid()
{
  const { JSDOM } = await import('jsdom');
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  globalThis.window = new JSDOM().window;
  try
  {
    const { default: mermaid } = await import('mermaid');
    // Skip building HTML labels when all we need is the diagram grammar.
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', htmlLabels: false });
    return mermaid;
  }
  finally
  {
    if (previous)
      Object.defineProperty(globalThis, 'window', previous);
    else
      delete globalThis.window;
  }
}

/** Match only Mermaid language tags, including those inside lists and blockquotes. */
function isDiagram(token)
{
  return token.type === 'fence' && /^mermaid(?:\s|$)/iu.test(token.info.trim());
}

/** A Markdown block ending at the end of a file may lack its closing fence. */
function hasClosingFence(token)
{
  const [start, end] = token.map;
  const lines = token.content.split('\n');
  if (lines.at(-1) === '')
    lines.pop();
  return end - start === lines.length + 2;
}

/** Report syntax failures at the opening fence. Let missing tooling fail the check itself. */
async function diagramProblem(token)
{
  if (!hasClosingFence(token))
    return 'Missing closing fence for Mermaid diagram';
  if (!token.content.trim())
    return 'Empty Mermaid diagram';
  parser ??= loadMermaid();
  const mermaid = await parser;
  try
  {
    await mermaid.parse(token.content);
  }
  catch (error)
  {
    const message = error instanceof Error ? error.message : String(error);
    const [summary] = message.split(/\r?\n/u);
    return summary.trim() || 'Invalid Mermaid diagram';
  }
}

/** Check every diagram, regardless of the section, subject or number of other diagrams. */
export async function checkDiagrams(tree)
{
  const findings = [];
  for (const [path, text] of tree)
  {
    if (basename(path) !== 'README.md')
      continue;
    for (const token of readMarkdown(text))
    {
      if (!isDiagram(token))
        continue;
      const message = await diagramProblem(token);
      if (message)
        findings.push({ path, rule: 'diagram', line: token.map[0] + 1, message });
    }
  }
  return findings;
}

/** @file Verify the two type declarations shared by gateway delivery and the saved route checks. */
import { isDeepStrictEqual } from 'node:util';

import ts from 'typescript';

const directive = /@ts-|eslint-|prettier-ignore|(?:istanbul|c8|v8)\s+ignore/iu;

/** Require exactly one original declaration for each name before comparing their contents. */
function gatewayTypes(source)
{
  let configuration;
  let acknowledgement;
  for (const statement of source.statements)
  {
    if (!ts.isTypeAliasDeclaration(statement))
      continue;
    if (statement.name.text === 'Configuration')
    {
      if (configuration)
        return;
      configuration = statement;
    }
    if (statement.name.text === 'GatewayAcknowledgement')
    {
      if (acknowledgement)
        return;
      acknowledgement = statement;
    }
  }
  if (configuration && acknowledgement)
    return { configuration, acknowledgement };
}

/** Only skip a summary that TypeScript attaches to the alias or one of its members. */
function attachedComments(alias, source)
{
  const positions = new Set();

  /** Inspect member documentation as well as the summary above the exported type. */
  function visit(node)
  {
    for (const doc of node.jsDoc ?? [])
    {
      const text = doc.getText(source);
      if (!directive.test(text))
        positions.add(doc.getStart(source));
    }
    ts.forEachChild(node, visit);
  }

  visit(alias);
  return positions;
}

/** Keep punctuation, binding names, literal spelling and every other token in order. */
function acknowledgementTokens(alias, source)
{
  const comments = attachedComments(alias, source);
  const offset = alias.getFullStart();
  const text = alias.getFullText(source);
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, text);
  const tokens = [];
  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan())
  {
    if (kind === ts.SyntaxKind.WhitespaceTrivia || kind === ts.SyntaxKind.NewLineTrivia)
      continue;
    if (kind === ts.SyntaxKind.MultiLineCommentTrivia &&
        comments.has(offset + scanner.getTokenStart()))
      continue;
    tokens.push([kind, scanner.getTokenText()]);
  }
  return tokens;
}

/** Return the original alias only after checking its exact dependencies and syntax. */
export function transferredAcknowledgement(before, after)
{
  if (before.parseDiagnostics.length || after.parseDiagnostics.length)
    return;
  const original = gatewayTypes(before);
  const moved = gatewayTypes(after);
  if (!original || !moved)
    return;
  if (original.configuration.getText(before) !== moved.configuration.getText(after))
    return;
  const trailing = ts.getTrailingCommentRanges(after.text, moved.acknowledgement.end);
  if (trailing?.length)
    return;
  const source = acknowledgementTokens(original.acknowledgement, before);
  const target = acknowledgementTokens(moved.acknowledgement, after);
  if (isDeepStrictEqual(source, target))
    return original.acknowledgement;
}

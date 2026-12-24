/** @file Check decision values in Angular expressions without mistaking visible text for a choice. */
import { createRequire } from 'node:module';

import { decisionField } from './check-typescript-style.mjs';

// Use the same parser and expression grammar as Web, including its control flow blocks.
const web = createRequire(new URL('../apps/web/package.json', import.meta.url));
const angular = web('@angular/compiler');
const comparisons = new Set(['==', '===', '!=', '!==']);
const defaults = new Set(['||', '??', '||=', '??=']);

/** Recognise both sides of a comparison and the value supplied by a fallback. */
function binaryUse(parent, literal)
{
  if (comparisons.has(parent.operation))
  {
    if (parent.left instanceof angular.TypeofExpression || parent.right instanceof angular.TypeofExpression)
      return;
    return 'comparison';
  }
  if (parent.right !== literal)
    return;
  if (defaults.has(parent.operation))
    return 'default';
  if (parent.operation === '=')
    return 'assignment';
}

/** Include case labels and inputs, leaving ordinary labels and CSS classes alone. */
function literalUse(parent, node)
{
  if (parent instanceof angular.Binary)
    return binaryUse(parent, node);
  if (parent instanceof angular.Conditional)
    return 'choice';
  if (parent instanceof angular.TmplAstSwitchBlockCase)
    return 'case';
  if (parent instanceof angular.TmplAstBoundAttribute && decisionField(parent.name))
    return 'assignment';
}

/** Report the source line in either a standalone template or the component that owns it. */
export function inspectTemplate(path, text, firstLine, findings)
{
  const template = angular.parseTemplate(text, path);
  if (template.errors?.length)
    throw new Error(path + ': ' + template.errors[0].msg);
  const visited = new Set();

  /** Preserve the binding in the comparison but omit application values from CI logs. */
  function add(node, kind, offset, name)
  {
    const line = firstLine + text.slice(0, offset).split('\n').length - 1;
    const detail = [name, node.value];
    findings.push({ rule: 'template ' + kind, path, line, detail });
  }

  /** Angular wraps expressions and shares source spans across related nodes. Visit each once. */
  function visit(node, parent)
  {
    if (!node || typeof node !== 'object' || visited.has(node))
      return;
    visited.add(node);
    if (node instanceof angular.ASTWithSource)
      return visit(node.ast, parent);
    if (node instanceof angular.TmplAstTextAttribute && decisionField(node.name))
      add(node, 'assignment', node.sourceSpan.start.offset, node.name);
    if (node instanceof angular.LiteralPrimitive && typeof node.value === 'string')
    {
      const kind = literalUse(parent, node);
      if (kind)
        add(node, kind, node.sourceSpan.start, parent.name ?? parent.left?.name);
    }
    for (const [key, value] of Object.entries(node))
    {
      if (key === 'span' || key.endsWith('Span'))
        continue;
      visit(value, node);
    }
  }
  visit(template.nodes);
}

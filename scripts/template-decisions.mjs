/** @file Check decision values in Angular expressions without mistaking visible text for a choice. */
import { createRequire } from 'node:module';

import { decisionField } from './check-typescript-style.mjs';

// Use the same parser and expression grammar as Web, including its control flow blocks.
const web = createRequire(new URL('../apps/web/package.json', import.meta.url));
const angular = web('@angular/compiler');
const html = new angular.DomElementSchemaRegistry();
const comparisons = new Set(['==', '===', '!=', '!==']);
const defaults = new Set(['||', '??', '||=', '??=']);

/**
 * Keep decision inputs on application components and directives. A native control's
 * type or the ARIA role of an element describes how the browser presents it.
 */
function nativeAttribute(attribute, tag)
{
  if (attribute.type === angular.BindingType.Class || attribute.type === angular.BindingType.Style)
    return true;
  if (attribute.type === angular.BindingType.Attribute &&
      (attribute.name === 'role' || attribute.name.startsWith('aria-')))
    return true;
  if (!tag || !html.hasElement(tag, []))
    return false;
  return attribute.name === 'role' || html.hasProperty(tag, attribute.name, []);
}

/** A choice in rendered text is a label. A choice passed into a function may select an action. */
function displaysText(node, tag, visible)
{
  if (node instanceof angular.TmplAstBoundText)
    return true;
  if (node instanceof angular.TmplAstBoundAttribute)
    return nativeAttribute(node, tag);
  if (node instanceof angular.Interpolation || node instanceof angular.Conditional)
    return visible;
  return false;
}

/** Follow assignments to either a named property or a literal index. */
function targetName(node)
{
  if (node instanceof angular.KeyedRead && node.key instanceof angular.LiteralPrimitive)
    return node.key.value;
  return node.name;
}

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
  if (parent.operation === '=' && decisionField(targetName(parent.left)))
    return 'assignment';
}

/** Include case labels and inputs, leaving ordinary labels and CSS classes alone. */
function literalUse(parent, node, visible)
{
  if (parent instanceof angular.Binary)
    return binaryUse(parent, node);
  if (parent instanceof angular.Conditional && !visible)
    return 'choice';
  if (parent instanceof angular.TmplAstSwitchBlockCase)
    return 'case';
  if (parent instanceof angular.TmplAstBoundAttribute && !visible && decisionField(parent.name))
    return 'assignment';
}

/** Recognise choices passed to a handler while leaving labels and browser calls alone. */
function actionArgument(parent, value)
{
  if (!(parent instanceof angular.Call || parent instanceof angular.SafeCall))
    return false;
  if (!/^[a-z][\w.-]*$/u.test(value))
    return false;
  const receiver = parent.receiver;
  const name = targetName(receiver);
  if (typeof name !== 'string' || receiver.receiver?.name === 'classList')
    return false;
  if (decisionField(name))
    return true;
  return /^(?:add|approve|change|choose|decide|reject|save|select|start|submit|toggle)(?:[A-Z]|$)/u.test(name);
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
  function visit(node, parent, tag, visible, handler = false)
  {
    if (!node || typeof node !== 'object' || visited.has(node))
      return;
    visited.add(node);
    if (Array.isArray(node))
    {
      for (const item of node)
        visit(item, parent, tag, visible, handler);
      return;
    }
    if (node instanceof angular.ASTWithSource)
      return visit(node.ast, parent, tag, visible, handler);
    if (node instanceof angular.TmplAstBoundEvent)
      handler = true;
    if (node instanceof angular.TmplAstElement)
      tag = node.name;
    if (node instanceof angular.TmplAstTextAttribute && decisionField(node.name) &&
        !nativeAttribute(node, tag))
      add(node, 'assignment', node.sourceSpan.start.offset, node.name);
    if (node instanceof angular.LiteralPrimitive && typeof node.value === 'string')
    {
      if (handler && actionArgument(parent, node.value))
      {
        const span = parent.receiver.sourceSpan;
        add(node, 'action', node.sourceSpan.start, text.slice(span.start, span.end));
        return;
      }
      const kind = literalUse(parent, node, visible);
      if (kind)
        add(node, kind, node.sourceSpan.start, parent.name ?? parent.left?.name);
    }
    const display = displaysText(node, tag, visible);
    for (const [key, value] of Object.entries(node))
    {
      if (key === 'span' || key.endsWith('Span'))
        continue;
      visit(value, node, tag, display, handler);
    }
  }
  visit(template.nodes);
}

/** @file Check Angular event handlers and control flow in inline and external templates. */

import {
  ParsedEventType,
  RecursiveAstVisitor,
  TmplAstRecursiveVisitor,
  parseTemplate,
} from '@angular/compiler';

const assignments = new Set(['=', '+=', '-=', '*=', '/=', '%=', '**=', '??=', '||=', '&&=']);
const oldDirectives = new Set(['ngIf', 'ngFor', 'ngForOf', 'ngSwitch', 'ngSwitchCase', 'ngSwitchDefault']);

/** Look inside conditional and chained expressions as well as a single click action. */
class Handler extends RecursiveAstVisitor
{
  /** Keep a reference to the public event so diagnostics point at the actual binding. */
  constructor(report)
  {
    super();
    this.report = report;
  }

  /** Pass a user action to a store instead of assigning to a value from the template. */
  visitBinary(expression, context)
  {
    if (assignments.has(expression.operation))
      this.report('template-state');
    super.visitBinary(expression, context);
  }

  /** Do not expose a writable signal through an otherwise read-only store property. */
  visitCall(expression, context)
  {
    if (expression.receiver.name === 'set' || expression.receiver.name === 'update')
      this.report('template-state');
    super.visitCall(expression, context);
  }
}

/** Angular expands structural directives and two-way bindings into separate template nodes. */
class View extends TmplAstRecursiveVisitor
{
  /** Use the containing file's reporter for both embedded and external templates. */
  constructor(report)
  {
    super();
    this.report = report;
  }

  /** Recognise the shorthand forms of the original structural directives. */
  visitTemplate(template)
  {
    for (const attribute of template.templateAttrs)
      this.visitBoundAttribute(attribute);
    super.visitTemplate(template);
  }

  /** Prefer built-in control flow such as @if and @for. */
  visitBoundAttribute(attribute)
  {
    if (oldDirectives.has(attribute.name))
      this.report('template-control', attribute);
  }

  /** Check explicit actions and Angular's implicit two-way assignment. */
  visitBoundEvent(event)
  {
    if (event.type === ParsedEventType.TwoWay)
      this.report('template-state', event);
    else
      event.handler.visit(new Handler(this.reportEvent.bind(this, event)));
  }

  /** Associate the offending handler with the event rather than its surrounding element. */
  reportEvent(event, rule)
  {
    this.report(rule, event);
  }
}

/** Use Angular's parser so comments, sample text and nested @if blocks are handled correctly. */
export function inspectTemplate(path, text, issues, firstLine = 1)
{
  const template = parseTemplate(text, path);
  const seen = new Set();

  /** Attribute expansion may reference the same binding twice, so count each location once. */
  function report(rule, binding)
  {
    const span = binding.sourceSpan;
    const location = rule + ':' + span.start.offset;
    if (seen.has(location))
      return;
    seen.add(location);
    const detail = span.toString();
    issues.push({ rule, path, detail, line: firstLine + span.start.line });
  }

  const visitor = new View(report);
  for (const node of template.nodes)
    node.visit(visitor);
}

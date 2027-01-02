/** @file Identify the operation choosing each saved event name for the ownership check. */
import ts from 'typescript';

import { AddonEventType } from '../libs/events/tools/requests/src/addon-requests.ts';
import { AccountEventType } from '../libs/events/connections/main/src/accounts.ts';
import { ProfileEventType } from '../libs/events/connections/main/src/profiles.ts';
import { OnboardingEventType } from '../libs/events/agents/onboarding/src/onboarding.ts';
import { ConversationEventType } from '../libs/events/conversations/main/src/chat-event-type.ts';
import { HostedImageEventType } from '../libs/events/tools/images/src/hosted-image.ts';
import { MaintenanceEventType } from '../libs/events/memory/records/src/memory.ts';
import { MemoryChangeEventType } from '../libs/events/memory/changes/src/memory-changes.ts';
import { MemoryContextEventType } from '../libs/events/memory/context/src/values.ts';
import { McpInstanceEventType } from '../libs/events/tools/instances/src/mcp-instance.ts';
import { RoutineEventType } from '../libs/events/routines/records/src/routines.ts';
import {
  ComputerTurnEventType,
  DelegationEventType,
} from '../libs/events/computers/main/src/delegation.ts';
import { TakeoverEvent } from '../libs/events/computers/control/src/control.ts';
import { ComputerReportType } from '../libs/events/conversations/reports/src/computer-report-type.ts';
import { DecisionEventType } from '../libs/events/decisions/src/decision-event.ts';
import { BudgetEventType } from '../libs/events/fields/src/budget.types.ts';
import { EffectEventType } from '../libs/events/effects/src/effects.ts';
import { egressDomainsEvent } from '../libs/events/egress/src/egress-domains.ts';
import { FileEventType } from '../libs/events/files/src/file-event-type.ts';
import {
  TeamMembershipEvent,
  teamCreated,
} from '../libs/events/people/membership/src/membership.ts';
import { MemberEvent } from '../libs/events/people/membership/src/records.ts';
import { OwnershipEventType } from '../libs/events/people/ownership/src/ownership.ts';
import { ProviderEventType } from '../libs/events/models/providers/src/choices.ts';
import { ApprovalEventType } from '../libs/events/tools/approvals/src/approval-decision.ts';
import { GatewayEventType } from '../libs/events/tools/gateway/src/gateway-configuration.ts';
import { ToolPermissionEventType } from '../libs/events/tools/permissions/src/tool-permissions.ts';
import { ToolRegistrationEventType } from '../libs/events/tools/registration/src/server.ts';
import { ToolDiscoveryEventType } from '../libs/events/tools/catalogue/src/discovery.ts';
import { ToolAdmissionEventType } from '../libs/events/tools/calls/src/tool-dispatch.ts';
import { ToolReviewEventType } from '../libs/events/tools/catalogue/src/review.ts';
import { declaration, sourceProgram } from './ci/bindings.mjs';

const eventOwners = new Map([
  ['@opencrane/events-egress/domains', {
    symbol: 'egressDomainsEvent',
    names: { type: egressDomainsEvent.type },
  }],
  ['@opencrane/events-tools-calls/dispatch', {
    symbol: 'ToolAdmissionEventType',
    names: ToolAdmissionEventType,
  }],
  ['@opencrane/events-tools-catalogue', {
    symbol: 'ToolDiscoveryEventType',
    names: ToolDiscoveryEventType,
  }],
  ['@opencrane/events-tools-catalogue/review', {
    symbol: 'ToolReviewEventType',
    names: ToolReviewEventType,
  }],
  ['@opencrane/events-computers/delegation', {
    groups: new Map([
      ['ComputerTurnEventType', ComputerTurnEventType],
      ['DelegationEventType', DelegationEventType],
    ]),
  }],
  ['@opencrane/events-computers-control/control', {
    symbol: 'TakeoverEvent',
    names: TakeoverEvent,
  }],
  ['@opencrane/events-connections/accounts', {
    symbol: 'AccountEventType',
    names: AccountEventType,
  }],
  ['@opencrane/events-connections/profiles', {
    symbol: 'ProfileEventType',
    names: ProfileEventType,
  }],
  ['@opencrane/events-tools-requests', { symbol: 'AddonEventType', names: AddonEventType }],
  ['@opencrane/events-agents-onboarding/names', {
    symbol: 'OnboardingEventType',
    names: OnboardingEventType,
  }],
  ['@opencrane/events-conversations/names', {
    symbol: 'ConversationEventType',
    names: ConversationEventType,
  }],
  ['@opencrane/events-tools-images', {
    symbol: 'HostedImageEventType',
    names: HostedImageEventType,
  }],
  ['@opencrane/events-tools-instances', {
    symbol: 'McpInstanceEventType',
    names: McpInstanceEventType,
  }],
  ['@opencrane/events-memory-records', { symbol: 'MaintenanceEventType', names: MaintenanceEventType }],
  ['@opencrane/events-memory-context/values', {
    symbol: 'MemoryContextEventType',
    names: MemoryContextEventType,
  }],
  ['@opencrane/events-memory-changes', {
    symbol: 'MemoryChangeEventType',
    names: MemoryChangeEventType,
  }],
  ['@opencrane/events-routines-records', { symbol: 'RoutineEventType', names: RoutineEventType }],
  ['@opencrane/events-conversations-reports', {
    symbol: 'ComputerReportType',
    names: ComputerReportType,
  }],
  ['@opencrane/events-decisions', { symbol: 'DecisionEventType', names: DecisionEventType }],
  ['@opencrane/events-fields/budget', { symbol: 'BudgetEventType', names: BudgetEventType }],
  ['@opencrane/events-effects', { symbol: 'EffectEventType', names: EffectEventType }],
  ['@opencrane/events-files/names', { symbol: 'FileEventType', names: FileEventType }],
  ['@opencrane/events-people-membership', {
    symbol: 'TeamMembershipEvent',
    names: TeamMembershipEvent,
    constants: { teamCreated },
  }],
  ['@opencrane/events-people-membership/records', {
    symbol: 'MemberEvent',
    names: MemberEvent,
  }],
  ['@opencrane/events-people-ownership', {
    symbol: 'OwnershipEventType',
    names: OwnershipEventType,
  }],
  ['@opencrane/events-models-providers/choices', {
    symbol: 'ProviderEventType',
    names: ProviderEventType,
  }],
  ['@opencrane/events-tools-approvals/decision', {
    symbol: 'ApprovalEventType',
    names: ApprovalEventType,
  }],
  ['@opencrane/events-tools-gateway', { symbol: 'GatewayEventType', names: GatewayEventType }],
  ['@opencrane/events-tools-registration/server', {
    symbol: 'ToolRegistrationEventType',
    names: ToolRegistrationEventType,
  }],
  ['@opencrane/events-tools-permissions', {
    symbol: 'ToolPermissionEventType',
    names: ToolPermissionEventType,
  }],
]);

/** Avoid binding files that cannot contain an import of a recorded event name. */
function usesEventNames(code)
{
  for (const owner of eventOwners.keys())
  {
    if (code.includes(owner))
      return true;
  }
  return false;
}

// Identify the operation choosing the event. A shared append helper can serve several owners.
const eventArguments = new Map([
  ['envelope', 2], ['appendMemoryPolicy', 2], ['appendProvider', 5],
  ['appendRoutineSendCheck', 6], ['saveToolCommand', 4],
]);

/** Keep aliases of the shared builders visible to the check. */
function importedNames(source) {
  const names = new Map();
  for (const statement of source.statements) {
    // Scheduled jobs also declare envelope(), but choose the type inside that function.
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === 'envelope' &&
        statement.parameters[2]?.name.text !== 'type') names.set('envelope', 'localEnvelope');
    if (!ts.isImportDeclaration(statement)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const entry of bindings.elements) {
      names.set(entry.name.text, entry.propertyName?.text ?? entry.name.text);
    }
  }
  return names;
}

/** Use the complete nesting so two local helpers with the same name remain separate. */
function operation(node) {
  const names = [];
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (ts.isClassLike(scope) && scope.name) names.unshift(scope.name.text);
    if (!ts.isFunctionLike(scope)) continue;
    const name = scope.name ?? scope.parent.name;
    if (name) names.unshift(name.getText());
  }
  return names.join('.') || '<module>';
}

/** Find the local choices for a variable, without borrowing another operation's values. */
function localValues(node) {
  const values = [];
  const name = node.text;
  /** Only follow assignments within the operation that makes this choice. */
  function visit(candidate) {
    if (ts.isFunctionLike(candidate)) return;
    if (ts.isVariableDeclaration(candidate) && candidate.name.text === name) {
      if (candidate.initializer) values.push(candidate.initializer);
    }
    if (ts.isBinaryExpression(candidate) && candidate.left.text === name &&
        candidate.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      values.push(candidate.right);
    }
    ts.forEachChild(candidate, visit);
  }
  const scope = ts.findAncestor(node, ts.isFunctionLike);
  visit(scope?.body ?? node.getSourceFile());
  if (!scope || values.length) return values;
  for (const param of scope.parameters) {
    if (param.name.text !== name) continue;
    if (!param.type || !ts.isUnionTypeNode(param.type)) return [];
    for (const type of param.type.types) {
      if (!ts.isLiteralTypeNode(type)) return [];
      values.push(type.literal);
    }
    return values;
  }
  const choices = destructuredChoices(node);
  if (choices.length) return choices;
  visit(node.getSourceFile());
  return values;
}

/** Accept only a single constant declared by this statement. */
function singleConstant(statement) {
  if (!ts.isVariableStatement(statement)) return;
  const list = statement.declarationList;
  if (!(list.flags & ts.NodeFlags.Const) || list.declarations.length !== 1) return;
  return list.declarations[0];
}

/** Only trust a named field when another property cannot replace it. */
function returnedField(object, name) {
  if (!ts.isObjectLiteralExpression(object)) return;
  let field;
  for (const property of object.properties) {
    if (!property.name || ts.isComputedPropertyName(property.name)) return;
    if (property.name.text !== name) continue;
    if (field || !ts.isPropertyAssignment(property)) return;
    field = property.initializer;
  }
  return field;
}

/** Match an unrenamed field with no default, such as the upload command's type. */
function readsField(binding, name) {
  if (!binding || !ts.isObjectBindingPattern(binding.name)) return false;
  for (const element of binding.name.elements) {
    if (element.name.text !== name) continue;
    return !element.propertyName && !element.initializer && !element.dotDotDotToken;
  }
  return false;
}

/** Keep a parameter or a local function from borrowing a different selector's choices. */
function localSelector(call, block) {
  if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return false;
  const name = call.expression.text;
  const scope = block.parent;
  if (!ts.isFunctionDeclaration(scope) || !ts.isSourceFile(scope.parent)) return false;
  for (const parameter of scope.parameters) {
    if (!ts.isIdentifier(parameter.name) || parameter.name.text === name) return false;
  }
  for (const statement of block.statements) {
    if (statement.name?.text === name) return false;
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (declaration.name.text === name) return false;
    }
  }
  return true;
}

/** Read the possible event names when a command immediately unpacks a local helper's reply. */
function destructuredChoices(node) {
  const block = ts.findAncestor(node, ts.isBlock);
  if (!block) return [];
  for (let i = 1; i < block.statements.length; i++) {
    const binding = singleConstant(block.statements[i]);
    if (!readsField(binding, node.text)) continue;
    const result = singleConstant(block.statements[i - 1]);
    if (!result?.initializer || !ts.isIdentifier(result.name)) return [];
    if (!binding.initializer || !ts.isIdentifier(binding.initializer)) return [];
    if (binding.initializer.text !== result.name.text) return [];
    const value = result.initializer;
    const call = ts.isAwaitExpression(value) ? value.expression : value;
    if (!localSelector(call, block)) return [];
    const fields = [];
    for (const reply of returnedTypes(call)) {
      const field = returnedField(reply, node.text);
      if (!field) return [];
      fields.push(field);
    }
    return fields;
  }
  return [];
}

/** Some commands map an action to an event in a plain local function. */
function returnedTypes(call) {
  const values = [];
  /** Collect only the selector's own returns. */
  function visit(node) {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression) values.push(node.expression);
    ts.forEachChild(node, visit);
  }
  for (const statement of call.getSourceFile().statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === call.expression.text &&
        statement.body) visit(statement.body);
  }
  return values;
}

/** Include each option in a table selected by the action in a command. */
function tableEntries(node) {
  const entries = [];
  if (!ts.isIdentifier(node.expression)) return entries;
  for (const table of localValues(node.expression)) {
    const value = ts.isAsExpression(table) ? table.expression : table;
    if (!ts.isObjectLiteralExpression(value)) return [];
    for (const property of value.properties) {
      if (!ts.isPropertyAssignment(property)) return [];
      entries.push(property.initializer);
    }
  }
  return entries;
}

/** Resolve imported names against their local scope and inspect other writers by syntax. */
function writerSource(file, code)
{
  if (!usesEventNames(code))
    return { source: ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true) };

  const files = new Map([[file, code]]);
  const program = sourceProgram(files, [file]);
  return { source: program.getSourceFile(file), checker: program.getTypeChecker() };
}

/** Resolve a single event or a field on a group of events through its actual runtime import. */
function importedEventName(node, checker)
{
  const direct = ts.isIdentifier(node);
  const reference = direct ? node : node.expression;
  const binding = declaration(reference, checker);
  if (!binding || !ts.isImportSpecifier(binding) || binding.isTypeOnly)
    return;
  const clause = binding.parent.parent;
  const symbol = binding.propertyName ?? binding.name;
  const owner = eventOwners.get(clause.parent.moduleSpecifier.text);
  if (clause.isTypeOnly || !owner)
    return;
  if (direct)
  {
    if (owner.constants && Object.hasOwn(owner.constants, symbol.text))
      return owner.constants[symbol.text];
    return;
  }
  // A turn and its delegation each have a Started field with a different event name.
  const names = symbol.text === owner.symbol ? owner.names : owner.groups?.get(symbol.text);
  const field = node.name.text;
  if (names && Object.hasOwn(names, field))
    return names[field];
}

/** Handle takeover and approval names built from a finite set of phases. */
function templateTypes(node, seen, checker) {
  const span = node.templateSpans[0];
  const result = [];
  for (const value of eventTypes(span.expression, checker, seen)) {
    if (value === 'unresolved undefined') continue;
    if (value.startsWith('unresolved ')) return ['unresolved ' + node.getText()];
    result.push(node.head.text + value + span.literal.text);
  }
  return result.length ? result : ['unresolved ' + node.getText()];
}

/** Follow literal alternatives. Leave opaque expressions visible as individual exceptions. */
function eventTypes(node, checker, seen = new Set()) {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (checker && (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)))
  {
    const name = importedEventName(node, checker);
    if (typeof name === 'string')
      return [name];
  }
  if (seen.has(node)) return ['unresolved ' + node.getText()];
  const next = new Set(seen);
  next.add(node);
  if (ts.isTemplateExpression(node) && node.templateSpans.length === 1) {
    return templateTypes(node, next, checker);
  }
  let values = [];
  if (ts.isElementAccessExpression(node)) values = tableEntries(node);
  if (ts.isIdentifier(node)) values = localValues(node);
  if (ts.isCallExpression(node)) values = returnedTypes(node);
  if (ts.isConditionalExpression(node)) values = [node.whenTrue, node.whenFalse];
  if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) ||
      ts.isSatisfiesExpression(node)) values = [node.expression];
  if (!values.length) return ['unresolved ' + node.getText()];
  const result = [];
  for (const value of values) result.push(...eventTypes(value, checker, next));
  return result;
}

/** Match actual event fields and the file and departure commands passed to shared appenders. */
function eventField(node, names) {
  const fields = new Map();
  for (const property of node.properties) {
    if (property.name) fields.set(property.name.text, property.initializer ?? property.name);
  }
  if (!fields.has('type')) return;
  const parent = node.parent;
  if (ts.isCallExpression(parent)) {
    const name = callName(parent, names);
    if (name === 'serverEvent') return fields.get('type');
    if (name === 'object' || name === 'strictObject') return;
  }
  const event = fields.has('silo') && fields.has('subject') && fields.has('data');
  const copy = fields.has('id') && fields.has('commandId') && fields.has('data');
  const file = fields.has('eventId') && fields.has('value');
  const change = fields.has('resource') && fields.has('data');
  const inline = ts.isPropertyAssignment(parent) && parent.name.text === 'event';
  if (event || copy || file || change || inline) return fields.get('type');
}

/** Handle named imports and calls through a namespace or class. */
function callName(call, names) {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return names.get(callee.text) ?? callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
}

/** Avoid counting object literals twice when a command names the fields before use. */
function serverArgument(node, names) {
  if (ts.isObjectLiteralExpression(node)) return;
  if (ts.isIdentifier(node)) {
    const values = localValues(node);
    if (values.length === 1 && ts.isObjectLiteralExpression(values[0]) &&
        eventField(values[0], names)) return;
  }
  return node;
}

/** Ignore similarly named local report and WebSocket helpers. */
function eventArgument(node, names) {
  const name = callName(node, names);
  const args = node.arguments;
  if (name === 'serverEvent' && args.length) return serverArgument(args[0], names);
  if (name === 'append' && ts.isIdentifier(node.expression)) {
    if (args.length === 2) return args[0];
    if (args.length >= 6) return args[3];
  }
  if (name === 'save' && args.length >= 8) return args[4];
  if (name === 'append' || name === 'save') {
    // Only the typed event argument counts here. Record's append receives an object.
    const candidates = name === 'save' ? [4] : [0, 3];
    for (const index of candidates) {
      const value = args[index];
      if (value && ts.isStringLiteralLike(value) && value.text.includes('.')) return value;
    }
  }
  return args[eventArguments.get(name)];
}

/** Report locations separately so moving a comment cannot create a new exception. */
export function eventWriters(file, code) {
  const { source, checker } = writerSource(file, code);
  const names = importedNames(source);
  const writers = [];
  /** Look for an event decision, including one sent through a callback. */
  function visit(node) {
    let choice;
    if (ts.isCallExpression(node)) choice = eventArgument(node, names);
    if (ts.isObjectLiteralExpression(node)) choice = eventField(node, names);
    if (choice) {
      const position = source.getLineAndCharacterOfPosition(node.getStart(source));
      for (const type of new Set(eventTypes(choice, checker))) {
        const site = { file, operation: operation(node), type, line: position.line + 1 };
        writers.push(site);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return writers;
}

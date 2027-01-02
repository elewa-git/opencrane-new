/** @file Check that all protected routes verify the signed-in user's organisation. */

import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { it } from 'vitest';
import { guardedSpendingRoute } from './spending-organisation.ts';

const source = join(import.meta.dirname, '..', '..', '..', 'src');
const signInRoutes = 'auth/routes.ts';
const spending = join(source, 'models', 'spending');
const spendingHandlerFile = join(spending, 'report.ts');
const spendingRouteFile = join(spending, 'spending.ts');
const profileRequestFile = join(source, 'integrations', 'profiles', 'profile-request.ts');
const permissionFile = fileURLToPath(import.meta.resolve('@opencrane/admin-requests'));
const memberFile = fileURLToPath(import.meta.resolve('@opencrane/conversations-participation/member-session'));
// Claiming the first owner and creating or accepting invitations stay in the installation's own
// organisation, even in development. A person allowed in by name from elsewhere cannot join
// through an invitation.
const strictOnPurpose = [
  'members/bootstrap.ts', 'members/routes.ts', 'members/invitations/invitation-routes.ts',
];
const apiRouteExceptions = ['members/bootstrap.ts'];
// Keep /healthz in server.ts public. It is outside /api and needs no session.
const routeMethods = new Set([
  'get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all', 'route',
]);

/** Record enough syntax to distinguish an API route from a file that only refers to a path. */
interface SourceChecks
{
  /** Collect the names of calls and method invocations. */
  calls: Set<string>;
  /** Flag string literals with the public API prefix. */
  hasApiPath: boolean;
  /** Count Fastify registrations so a checked route cannot cover an extra handler. */
  registrations: number;
}

/** Find all Server TypeScript files, including nested routes. */
async function sourceFiles(directory: string): Promise<string[]>
{
  const files: string[] = [];
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      const children = await sourceFiles(path);
      files.push(...children);
    } else if (entry.name.endsWith('.ts')) {
      files.push(path);
    }
  }
  return files;
}

/** Find routes and session checks in the TypeScript source. */
function inspectSource(file: string, text: string): SourceChecks
{
  const parsed = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const checks: SourceChecks = { calls: new Set<string>(), hasApiPath: false, registrations: 0 };

  /** Check each call and API path, including those inside route handlers. */
  function visit(node: ts.Node): void
  {
    if (ts.isStringLiteralLike(node) && /^\/api(?:\/|$)/u.test(node.text)) {
      checks.hasApiPath = true;
    }
    if (ts.isCallExpression(node)) {
      const expression = node.expression;
      if (ts.isIdentifier(expression)) {
        checks.calls.add(expression.text);
      } else if (ts.isPropertyAccessExpression(expression)) {
        checks.calls.add(expression.name.text);
        if (routeMethods.has(expression.name.text)) {
          checks.registrations++;
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(parsed);
  return checks;
}

/** Keep direct comparisons with the installation organisation out of shared session checks. */
async function comparesThroughSharedCheck(): Promise<void>
{
  const strict = /orgId\s*[!=]==\s*\w*\.?expectedOrgId|expectedOrgId\s*[!=]==\s*\w*\.?orgId/u;
  const offenders: string[] = [];
  const files = await sourceFiles(source);
  files.push(memberFile, permissionFile);
  for (const file of files) {
    const name = relative(source, file);
    if (strictOnPurpose.includes(name))
      continue;
    const text = await readFile(file, 'utf8');
    if (strict.test(text))
      offenders.push(name);
  }
  assert.deepEqual(offenders, []);
}

/** Allow initial admission only in the sign-in routes. */
async function limitsSignInCheckToAuthRoutes(): Promise<void>
{
  const offenders: string[] = [];
  const files = await sourceFiles(source);
  files.push(memberFile, permissionFile);
  for (const file of files) {
    const name = relative(source, file);
    if (name === signInRoutes)
      continue;
    const text = await readFile(file, 'utf8');
    const checks = inspectSource(file, text);
    if (checks.calls.has('isIdentityAllowed'))
      offenders.push(name);
  }
  assert.deepEqual(offenders, []);
}

/** Follow each named operation so a check elsewhere in the file cannot hide a missing call. */
function callsInside(file: string, text: string, name: string): Set<string>
{
  const parsed = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  for (const statement of parsed.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name && statement.body) {
      const body = statement.body.getText(parsed);
      return inspectSource(file, body).calls;
    }
  }
  throw new Error(`Missing ${name} in ${file}`);
}

/** Check the HTTP guard and the session code that runs before conversation access. */
async function guardChecksOrganisation(): Promise<boolean>
{
  const guardFile = join(source, 'members', 'guard.ts');
  const guardText = await readFile(guardFile, 'utf8');
  const guard = callsInside(guardFile, guardText, 'requireMember');
  const memberText = await readFile(memberFile, 'utf8');
  const session = callsInside(memberFile, memberText, 'requireMemberSession');
  const candidate = callsInside(memberFile, memberText, 'memberCandidate');
  return guard.has('requireMemberSession') && session.has('memberCandidate')
    && candidate.has('isOrganisationSession');
}

/** Check the shared start of every tool profile request, for reads and for changes. */
async function profileRequestChecksOrganisation(): Promise<boolean>
{
  const text = await readFile(profileRequestFile, 'utf8');
  const session = callsInside(profileRequestFile, text, 'profileSession');
  const change = callsInside(profileRequestFile, text, 'readProfileChange');
  return session.has('isOrganisationSession') && change.has('profileSession');
}

/** Name the shared checks that were themselves found to check the organisation. */
async function organisationChecks(): Promise<Set<string>>
{
  const checks = new Set(['isOrganisationSession']);
  if (await guardChecksOrganisation()) {
    checks.add('requireMember');
  }
  if (await profileRequestChecksOrganisation()) {
    checks.add('profileSession');
    checks.add('readProfileChange');
  }
  return checks;
}

/** Accept a direct organisation check or one of the complete shared checks. */
function checksSessionOrganisation(routeChecks: SourceChecks, trusted: Set<string>): boolean
{
  for (const name of trusted) {
    if (routeChecks.calls.has(name)) {
      return true;
    }
  }
  return false;
}

/** Report protected routes that skip organisation checks. */
async function checksApiRouteFiles(): Promise<void>
{
  const trusted = await organisationChecks();
  const spendingHandler = await readFile(spendingHandlerFile, 'utf8');
  const offenders: string[] = [];
  const files = await sourceFiles(source);
  files.push(permissionFile);
  for (const file of files) {
    const name = relative(source, file);
    if (apiRouteExceptions.includes(name))
      continue;
    const text = await readFile(file, 'utf8');
    const checks = inspectSource(file, text);
    if (!checks.hasApiPath || !checks.registrations)
      continue;
    const checksOrganisation = dirname(file) === spending
      ? checks.registrations === 1 && guardedSpendingRoute(text, spendingHandler)
      : checksSessionOrganisation(checks, trusted);
    if (!checksOrganisation)
      offenders.push(name);
  }
  assert.deepEqual(offenders, []);
}

it('compares the session organisation only through the shared check', comparesThroughSharedCheck);
it('uses isIdentityAllowed only in sign-in routes', limitsSignInCheckToAuthRoutes);
it('checks the organisation in every API route file except the first-owner claim',
  checksApiRouteFiles);

/** Verify that only the imported factory can supply the route's actual handler. */
async function checksSpendingRegistration()
{
  const route = await readFile(spendingRouteFile, 'utf8');
  const handler = await readFile(spendingHandlerFile, 'utf8');
  assert.equal(guardedSpendingRoute(route, handler), true);
  const bypass = route.replace('app.get(reportPath, handle)', 'app.get(reportPath, other)');
  const otherModule = route.replace('./report.ts', './different.ts');
  const extra = route.replace('app.get(', 'app.get(reportPath, other); app.get(');
  const shadow = route.replace('const handle', 'const spendingHandler = other; const handle');
  assert.equal(guardedSpendingRoute(bypass, handler), false);
  assert.equal(guardedSpendingRoute(otherModule, handler), false);
  assert.equal(guardedSpendingRoute(extra, handler), false);
  assert.equal(guardedSpendingRoute(shadow, handler), false);
}

/** A later, shadowed or unused organisation check cannot protect a spending lookup. */
async function checksSpendingOrder()
{
  const route = await readFile(spendingRouteFile, 'utf8');
  const handler = await readFile(spendingHandlerFile, 'utf8');
  const check = 'isOrganisationSession(config, session)';
  const missing = handler.replace(check, 'true');
  const wrong = handler.replace('!isOrganisationSession', 'isOrganisationSession');
  const earlyRead = handler.replace('if (!' + check, 'report.loadPage(); if (!' + check);
  const shadow = handler.replace('const query', 'function isOrganisationSession() {} const query');
  const bypass = handler.replace('return handle;', 'return other;');
  const unexported = handler.replace('export function spendingHandler', 'function spendingHandler');
  assert.equal(guardedSpendingRoute(route, missing), false);
  assert.equal(guardedSpendingRoute(route, wrong), false);
  assert.equal(guardedSpendingRoute(route, earlyRead), false);
  assert.equal(guardedSpendingRoute(route, shadow), false);
  assert.equal(guardedSpendingRoute(route, bypass), false);
  assert.equal(guardedSpendingRoute(route, unexported), false);
}

it('requires the imported spending handler on the registered route', checksSpendingRegistration);
it('requires the organisation refusal before any spending lookup', checksSpendingOrder);

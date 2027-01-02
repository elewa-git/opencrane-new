/** @file Provide the tool definitions used to exercise Memory access through the gateway. */
import { catalogueEvidence, toolEvidence } from '@opencrane/models-runtime-fixture/catalogue';

const reviewedActions = {
  Recall: 'Read saved memory',
  Remember: 'Save memory',
  Change: 'Change saved memory',
} as const;

const recallReview = { action: reviewedActions.Recall, consequence: 'Saved facts are returned.',
  targetArgument: 'scopeId', fields: ['scopeId', 'query'], stepUp: false };
const rememberReview = { action: reviewedActions.Remember, consequence: 'A new personal fact is saved.',
  targetArgument: 'scopeId', fields: ['scopeId', 'text', 'dependsOn'], stepUp: false };
const recallDeclaration = { name: 'recall', reviewed: true, costCents: 0,
  review: recallReview };
const rememberDeclaration = { name: 'remember', reviewed: true, costCents: 0,
  review: rememberReview };
/** Describe which scope and query the test assistant may search. */
export const recallTool = toolEvidence(recallDeclaration);
/** Identify the fields reviewed before a test can save a fact. */
export const rememberTool = toolEvidence(rememberDeclaration);
const changeReview = { action: reviewedActions.Change, consequence: 'A fact is replaced or forgotten.',
  targetArgument: 'memoryId', fields: ['memoryId', 'expectedRevision'], stepUp: false };
const forgetDeclaration = { name: 'forget', reviewed: true, costCents: 0,
  review: changeReview };
const correctDeclaration = { name: 'correct', reviewed: true, costCents: 0,
  review: changeReview };
/** Bind removal to the reviewed version of the fact. */
export const forgetTool = toolEvidence(forgetDeclaration);
/** Bind the replacement text to the reviewed version of the fact. */
export const correctTool = toolEvidence(correctDeclaration);
/** Publish these four reviewed tools together for the test gateway. */
export const memoryCatalogue = catalogueEvidence([recallTool, rememberTool, forgetTool, correctTool]);

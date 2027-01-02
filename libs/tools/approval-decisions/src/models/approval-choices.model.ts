/** @file Name the states of an approval and the choices a member can make. */
import { approvalCardsSchema, approvalDecisionSchema } from '@opencrane/protocol-tools-approvals';

/** Stages of an approval, using the values that members' cards already show. */
export const states = approvalCardsSchema.element.shape.state.enum;

/** Answers a member can give, using the values accepted from the browser. */
export const choices = approvalDecisionSchema.shape.decision.enum;

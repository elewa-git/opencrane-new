import { chatIdSchema } from '@opencrane/events-conversations/ids';

export const idSchema = chatIdSchema;
type MemberStatus = 'refused' | 'access_applying' | 'unavailable';

export class MemberRefusal extends Error {
  readonly statusCode: 401 | 403 | 425 | 503;
  readonly status: MemberStatus;

  /** Keep the cause available to the caller without putting it in the response status. */
  constructor(
    statusCode: 401 | 403 | 425 | 503,
    status: MemberStatus,
    options?: ErrorOptions,
  ) {
    super(status, options);
    this.name = 'MemberRefusal';
    this.statusCode = statusCode;
    this.status = status;
  }
}

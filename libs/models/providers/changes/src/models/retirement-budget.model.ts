/** @file Describe the payer and limits that a replacement model would use. */


/** Say whether personal chats have a payer and money to spend. */
export type BudgetStatus = {
  /** Show that a payer and both limits are set. */
  configured: boolean;
  /** Name the group that pays for personal chats. */
  defaultPayer: string | undefined;
  /** Give the daily limit in euro cents. */
  dailyCents: number;
  /** Give the monthly limit in euro cents. */
  monthlyCents: number;
};

/** Collect the installation's budget settings while its history is read. */
export type BudgetConfiguration = {
  /** Name the paying group once one has been chosen. */
  defaultPayer?: string;
  /** Give the latest daily limit in euro cents, or zero when none is set. */
  dailyCents: number;
  /** Give the latest monthly limit in euro cents, or zero when none is set. */
  monthlyCents: number;
};

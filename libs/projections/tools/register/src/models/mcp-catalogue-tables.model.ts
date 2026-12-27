/** @file Name the set of tables that one copy of the tool register uses. */

/** Keep the live tables and the rebuild tables in the same shape. */
export interface McpCatalogueTables
{
  /** Hold each server’s stage, policy and tool count. */
  catalogue: string;
  /** Hold the access choice for each tool. */
  toolModes: string;
  /** Hold the evidence for each publication. */
  publications: string;
}

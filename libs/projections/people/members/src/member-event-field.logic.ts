/** @file Read a required text field from a saved member event. */

/** Stop replay when a member event lacks a field that its rules need. */
export function field(data: unknown, name: string): string
{
  if (typeof data !== "object" || data === null || !(name in data)) {
    throw new Error("Missing member field");
  }
  const value: unknown = Reflect.get(data, name);
  if (typeof value !== "string") {
    throw new Error("Invalid member field");
  }
  return value;
}

/** Billed parts of an Arabic SMS: 70 characters alone, or 67 each when split. */
export function smsParts(body: string): number {
  // String length counts UTF-16 units, which is what the SMS standard counts.
  return body.length <= 70 ? 1 : Math.ceil(body.length / 67);
}

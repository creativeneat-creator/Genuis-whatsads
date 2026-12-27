/**
 * Safely serializes a value for embedding inside an inline HTML <script> block.
 * Escapes characters that can prematurely close </script> tags or break JS parsing.
 */
export function safeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

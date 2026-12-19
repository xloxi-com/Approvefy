/**
 * Serializers for values the app writes into theme Liquid files.
 * Theme files are parsed twice — by Liquid on Shopify, then by the browser — so every
 * interpolated value must be inert for both.
 */

const HTML_SCRIPT_UNSAFE_CHARS: Record<string, string> = {
  "<": "\\u003c",
  ">": "\\u003e",
  "&": "\\u0026",
  "\u2028": "\\u2028",
  "\u2029": "\\u2029",
};

/**
 * JSON for an inline `<script>` element. `<`, `>` and `&` are escaped so a value can't close the
 * element (`</script>`) or open an HTML comment; U+2028/U+2029 are escaped for pre-ES2019 parsers.
 * The output parses back to exactly the same value.
 */
export function serializeJsonForInlineScript(value: unknown): string {
  const json = JSON.stringify(value);
  if (json === undefined) return "null";
  return json.replace(/[<>&\u2028\u2029]/g, (ch) => HTML_SCRIPT_UNSAFE_CHARS[ch]);
}

/**
 * JSON for an inline `<script>` inside a Liquid template. Also escapes any `{` that would start a
 * Liquid `{{` output or `{%` tag. Structural JSON braces are never followed by `{` or `%`, so only
 * braces inside string values are affected.
 */
export function serializeJsonForLiquidInlineScript(value: unknown): string {
  return serializeJsonForInlineScript(value).replace(/\{(?=[{%])/g, "\\u007b");
}

/**
 * A Liquid expression that evaluates to `value` exactly. Liquid string literals have no escape
 * sequences and the tag ends at the first `%}`, so arbitrary text is embedded as Base64.
 */
export function liquidStringExpression(value: string): string {
  return `"${Buffer.from(String(value), "utf8").toString("base64")}" | base64_decode`;
}

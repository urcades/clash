// Validate a JSON file against the published paper-doll/v3 schema.
// Usage: node schema.mjs <file.json>. Exit 0 when valid, 1 (with messages) otherwise.
// Supports only the keywords that schema uses: type, required, properties,
// additionalProperties (false or a schema), propertyNames, items, enum, const,
// pattern, $ref into #/$defs, and boolean schemas.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const schemaPath = join(here, "../../../.reference/paperdoll/schema/paper-doll-v3.schema.json");
const root = JSON.parse(readFileSync(schemaPath, "utf8"));
const input = JSON.parse(readFileSync(process.argv[2], "utf8"));

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const typeOf = (v) =>
  v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v;
const typeMatches = (want, v) =>
  typeOf(v) === want || (want === "number" && typeof v === "number");
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function resolve(ref) {
  if (!ref.startsWith("#/")) throw new Error(`unsupported $ref ${ref}`);
  return ref.slice(2).split("/").reduce((node, key) => node[key], root);
}

const KNOWN = new Set([
  "$schema", "$id", "title", "description", "$defs", "$ref", "type", "required", "properties",
  "additionalProperties", "propertyNames", "items", "enum", "const", "pattern",
]);

function check(schema, value, path, errors) {
  if (schema === true) return;
  if (schema === false) return void errors.push(`${path}: not allowed`);
  for (const key of Object.keys(schema)) {
    if (!KNOWN.has(key)) throw new Error(`unsupported schema keyword "${key}" at ${path}`);
  }
  if (schema.$ref) return check(resolve(schema.$ref), value, path, errors);
  if ("const" in schema && !equal(schema.const, value)) {
    errors.push(`${path}: expected ${JSON.stringify(schema.const)}`);
  }
  if (schema.enum && !schema.enum.some((e) => equal(e, value))) {
    errors.push(`${path}: not one of ${JSON.stringify(schema.enum)}`);
  }
  if (schema.type && !typeMatches(schema.type, value)) {
    return void errors.push(`${path}: expected ${schema.type}, got ${typeOf(value)}`);
  }
  if (schema.pattern && typeof value === "string" && !new RegExp(schema.pattern).test(value)) {
    errors.push(`${path}: "${value}" does not match ${schema.pattern}`);
  }
  if (Array.isArray(value) && schema.items !== undefined) {
    value.forEach((item, i) => check(schema.items, item, `${path}[${i}]`, errors));
  }
  if (isObject(value)) {
    for (const key of schema.required ?? []) {
      if (!(key in value)) errors.push(`${path}: missing required "${key}"`);
    }
    const props = schema.properties ?? {};
    for (const [key, item] of Object.entries(value)) {
      const at = `${path}.${key}`;
      if (schema.propertyNames) check(schema.propertyNames, key, `${at}<name>`, errors);
      if (key in props) check(props[key], item, at, errors);
      else if (schema.additionalProperties === false) errors.push(`${at}: unknown key`);
      else if (schema.additionalProperties !== undefined) check(schema.additionalProperties, item, at, errors);
    }
  }
}

const errors = [];
check(root, input, "$", errors);
if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}

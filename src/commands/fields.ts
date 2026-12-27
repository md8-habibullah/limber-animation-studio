/*
 * What a command can be told. Each field is a small piece of JSON Schema, which AI apps read as it
 * is, and carries its type along for the code.
 */
export interface Schema {
  type: "number" | "integer" | "string" | "boolean" | "array" | "object";
  description?: string;
  enum?: readonly string[];
  minimum?: number;
  maximum?: number;
  items?: Schema;
  minItems?: number;
  maxItems?: number;
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean | Schema;
}
declare const holds: unique symbol;
export interface Field<T> { readonly schema: Schema; readonly needed: boolean; readonly [holds]?: T }
interface Needed<T> extends Field<T> { readonly needed: true }

type Shape = Readonly<Record<string, Field<unknown>>>;
type TypeOf<F> = F extends Field<infer T> ? T : never;
type NeededKeys<S extends Shape> = { [K in keyof S]: S[K] extends Needed<unknown> ? K : never }[keyof S];
export type SettingsOf<S extends Shape> = { -readonly [K in NeededKeys<S>]: TypeOf<S[K]> } & { -readonly [K in Exclude<keyof S, NeededKeys<S>>]?: TypeOf<S[K]> };

const make = <T>(schema: Schema): Field<T> => ({ schema, needed: false });
/** Marks a setting that has to be given. */
export const need = <T>(field: Field<T>): Needed<T> => ({ ...field, needed: true });

export const num = (description: string, minimum: number, maximum: number) => make<number>({ type: "number", description, minimum, maximum });
export const int = (description: string, minimum: number, maximum: number) => make<number>({ type: "integer", description, minimum, maximum });
export const text = (description: string) => make<string>({ type: "string", description });
export const yes = (description: string) => make<boolean>({ type: "boolean", description });
export const one = <const T extends string>(description: string, of: readonly T[]) => make<T>({ type: "string", description, enum: of });
export const list = <T>(description: string, of: Field<T>, minItems = 1, maxItems = 200) => make<T[]>({ type: "array", description, items: of.schema, minItems, maxItems });
export const point = (description: string, of: number) => make<number[]>({ type: "array", description, items: { type: "number" }, minItems: of, maxItems: of });
export function group<const S extends Shape>(description: string, shape: S): Field<SettingsOf<S>> {
  return make({ ...objectOf(shape), description });
}
/** Values under names that are not known beforehand, such as bones. */
export const named = <T>(description: string, of: Field<T>) => make<Record<string, T>>({ type: "object", description, additionalProperties: of.schema });
/** Values under some of a known set of names. */
export const some = <const K extends string, T>(description: string, names: readonly K[], of: Field<T>) =>
  make<Partial<Record<K, T>>>({ type: "object", description, properties: Object.fromEntries(names.map((n) => [n, of.schema])), additionalProperties: false });

export function objectOf(shape: Shape): Schema {
  const required = Object.entries(shape).filter(([, f]) => f.needed).map(([k]) => k);
  return { type: "object", properties: Object.fromEntries(Object.entries(shape).map(([k, f]) => [k, f.schema])), ...(required.length && { required }), additionalProperties: false };
}

/** How many changes turn one word into another, for finding what was meant. */
function apart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let k = 1; k <= b.length; k++) next.push(Math.min(row[k]! + 1, next[k - 1]! + 1, row[k - 1]! + Number(a[i - 1] !== b[k - 1])));
    row = next;
  }
  return row[b.length]!;
}
const plain = (s: string) => s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
/** Whether two names differ only in spaces, signs and capitals, as "walk loop" and "Walk_Loop". */
export const alike = (a: string, b: string): boolean => a === b || (plain(a) !== "" && plain(a) === plain(b));
/** The name out of a list that was most likely meant, or null. */
export function meant(word: string, names: readonly string[]): string | null {
  const w = plain(word);
  if (!w) return null;
  const same = names.find((n) => plain(n) === w);
  if (same) return same;
  const near = names.map((n) => ({ n, by: apart(w, plain(n)) })).sort((a, b) => a.by - b.by)[0];
  return near && near.by <= Math.max(1, Math.floor(w.length / 3)) ? near.n : null;
}
/** What to say after "there is no such name": the one that was likely meant, or those with that word in them. */
export function hint(word: string, names: readonly string[]): string {
  const near = meant(word, names);
  if (near) return ` Did you mean "${near}"?`;
  const words = word.split(/[^\p{L}\p{M}\p{N}]+/u).map(plain).filter((w) => w.length > 2);
  const some = [...new Set(names.filter((n) => words.some((w) => plain(n).includes(w))))].slice(0, 8);
  return some.length ? ` There ${some.length > 1 ? "are" : "is"} ${some.map((n) => `"${n}"`).join(", ")}.` : "";
}
const few = (names: readonly string[]) => (names.length > 40 ? `${names.slice(0, 40).join(", ")} and ${names.length - 40} more` : names.join(", "));

/**
 * Checks settings and gives them back clean. What was clearly meant is put right: a number written
 * as text, one value where a list is expected. Anything else is refused in words that say what to do.
 */
export function checked(schema: Schema, value: unknown, at = ""): unknown {
  const it = at ? `"${at}"` : "The settings";
  const wrong = (text: string) => new Error(`${it} ${text}`);
  if (schema.type === "object") {
    if (typeof value === "string" && value.trim().startsWith("{")) { try { value = JSON.parse(value); } catch { /* It is refused below. */ } }
    if (!value || typeof value !== "object" || Array.isArray(value)) throw wrong("must be an object with named values.");
    const out: Record<string, unknown> = {};
    const names = Object.keys(schema.properties ?? {});
    for (const [key, v] of Object.entries(value)) {
      if (v === undefined || v === null) continue;
      const own = names.includes(key) ? schema.properties![key]! : typeof schema.additionalProperties === "object" ? schema.additionalProperties : null;
      if (!own) {
        const near = meant(key, names);
        throw new Error(`There is no "${at ? `${at}.` : ""}${key}". ${near ? `Did you mean "${near}"?` : names.length ? `These can be given: ${few(names)}.` : "Nothing can be set here."}`);
      }
      out[key] = checked(own, v, at ? `${at}.${key}` : key);
    }
    for (const key of schema.required ?? []) if (!(key in out)) throw new Error(`"${at ? `${at}.` : ""}${key}" is missing. ${schema.properties![key]!.description ?? ""}`.trim());
    return out;
  }
  if (schema.type === "array") {
    if (typeof value === "string" && value.trim().startsWith("[")) { try { value = JSON.parse(value); } catch { /* It is taken as one value below. */ } }
    const all = Array.isArray(value) ? value : [value];
    if (all.length < (schema.minItems ?? 0) || all.length > (schema.maxItems ?? Infinity))
      throw wrong(schema.minItems === schema.maxItems ? `needs ${schema.minItems} numbers.` : all.length ? `can hold ${schema.maxItems} at most. It has ${all.length}.` : "is empty.");
    return all.map((v, i) => checked(schema.items!, v, `${at}[${i}]`));
  }
  if (schema.type === "boolean") {
    if (typeof value === "string" && /^(true|false|yes|no|on|off)$/i.test(value)) return /^(true|yes|on)$/i.test(value);
    if (typeof value !== "boolean") throw wrong("must be true or false.");
    return value;
  }
  if (schema.type === "string") {
    if (typeof value === "number") value = String(value);
    if (typeof value !== "string") throw wrong("must be text.");
    if (!schema.enum || schema.enum.includes(value as string)) return value;
    const near = meant(value as string, schema.enum);
    if (near && plain(near) === plain(value as string)) return near;
    throw wrong(`cannot be "${value as string}". ${near ? `Did you mean "${near}"? ` : ""}Choose one of: ${few(schema.enum)}.`);
  }
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) value = Number(value);
  if (typeof value !== "number" || !Number.isFinite(value)) throw wrong("must be a number.");
  if (schema.type === "integer") value = Math.round(value);
  if ((value as number) < schema.minimum! || (value as number) > schema.maximum!) throw wrong(`must be from ${schema.minimum} to ${schema.maximum}. It was ${value as number}.`);
  return value;
}

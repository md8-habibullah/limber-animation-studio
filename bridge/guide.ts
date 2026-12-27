import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { meant, type Schema } from "../src/commands/fields";
import { infoOf, NAMES, schemaOf } from "../src/commands/list";

/* The written guides for AI apps. They are the files of the skill, so there is one text for all. */

export interface Topic { readonly id: string; readonly about: string }

/** The settings of a command in words, one on each line. */
export function inWords(schema: Schema, deep = 0): string[] {
  const own = schema.type === "array" ? schema.items! : schema;
  if (own.type !== "object" || !own.properties) return [];
  return Object.entries(own.properties).flatMap(([name, s]) => {
    const kind = s.enum ? `one of ${s.enum.join(", ")}` : s.type === "array" ? `list${s.minItems === s.maxItems && s.minItems ? ` of ${s.minItems}` : ""}` : s.type === "boolean" ? "true or false" : s.type;
    const span = s.minimum !== undefined ? `, ${s.minimum} to ${s.maximum}` : "";
    return [`${"  ".repeat(deep)}- ${name} (${kind}${span}${own.required?.includes(name) ? ", needed" : ""}): ${s.description ?? ""}`, ...inWords(s, deep + 1)];
  });
}

export class Guide {
  readonly topics: readonly Topic[];
  private readonly texts = new Map<string, string>();
  /** `folder` is the skill: SKILL.md, and `references` with one file for each topic. */
  constructor(folder: string | null) {
    const topics: Topic[] = [];
    const places = folder && existsSync(join(folder, "references")) ? readdirSync(join(folder, "references")).filter((n) => n.endsWith(".md")).sort() : [];
    for (const name of places) {
      const text = readFileSync(join(folder!, "references", name), "utf8");
      const id = name.slice(0, -3);
      this.texts.set(id, text);
      // The first paragraph under the heading says what it is for.
      topics.push({ id, about: text.split(/\r?\n\r?\n/)[1]?.replace(/\s+/g, " ").replace(/\.$/, "") ?? "" });
    }
    this.topics = topics;
  }
  read(topic: string): string {
    const all = [...this.texts.keys()];
    const names = NAMES.filter((n) => !infoOf(n).screen);
    const found = meant(topic, all) ?? all.find((t) => topic.toLowerCase().includes(t));
    if (found) return this.texts.get(found)!;
    const command = names.find((n) => n === meant(topic, names));
    if (command) { const words = inWords(schemaOf(command)); return `${command}: ${infoOf(command).about}\n${words.length ? `Settings:\n${words.join("\n")}` : "It has no settings."}`; }
    throw new Error(`There is no guide called "${topic}". Topics: ${all.join(", ")}. Commands: ${names.join(", ")}.`);
  }
}

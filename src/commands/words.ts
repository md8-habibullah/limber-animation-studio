/*
 * Animations have the names their makers gave them. People look for them in their own words: "run"
 * for a jog, "attack" for a punch. This knows which words mean the same.
 */
const ALIKE: readonly (readonly [said: string, called: string])[] = [
  ["run", "jog sprint"], ["race", "sprint"], ["stroll march step", "walk"], ["sneak stealth crawl", "crouch"],
  ["attack fight combat hit", "punch melee sword attack"], ["strike slash stab swing", "sword attack melee"], ["box uppercut", "punch hook"], ["kick", "melee"],
  ["hurt pain damage stagger flinch", "hit"], ["die dead kill", "death"], ["fall collapse", "death knockback"],
  ["shoot gun fire weapon aim", "pistol shoot"], ["magic cast wizard mage", "spell"], ["guard defend protect parry", "block shield"],
  ["dodge tumble somersault evade", "roll dash"], ["leap hop", "jump"], ["celebrate party happy cheer", "dance"],
  ["stand wait breathe rest", "idle"], ["sit seat chair", "sitting"], ["wake rise", "lay idle"], ["sleep lie", "lay"],
  ["speak chat conversation", "talking"], ["call mobile", "phone"], ["agree yes", "nodding"], ["refuse no disagree", "shaking"],
  ["eat drink food potion", "consume"], ["grab take lift", "pick up"], ["open use button press door touch reach", "interact"], ["hold bring box", "carry"],
  ["axe wood cut", "chopping"], ["garden plant seed", "farm"], ["repair mend craft work", "fixing"], ["car steer", "driving"], ["shove", "push"], ["toss", "throw"],
  ["undead monster", "zombie"], ["ladder wall", "climb"], ["light lamp", "torch lantern"], ["water", "swim watering"], ["still", "idle"],
];
const SAME = new Map<string, readonly string[]>();
for (const [said, called] of ALIKE) for (const word of said.split(" ")) SAME.set(word, [...(SAME.get(word) ?? []), ...called.split(" ")]);

/** "running" is run, "dying" is die and "attacks" is attack. */
function plainForms(word: string): string[] {
  const forms = [word];
  const add = (stem: string) => { if (stem.length > 1) forms.push(stem, `${stem}e`); if (/([b-df-hj-np-tv-z])\1$/.test(stem)) forms.push(stem.slice(0, -1)); };
  if (word === "dying" || word === "lying") forms.push(`${word[0]}ie`);
  else if (word.length > 4 && word.endsWith("ing")) add(word.slice(0, -3));
  else if (word.length > 3 && word.endsWith("ed")) add(word.slice(0, -2));
  else if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) forms.push(word.slice(0, -1));
  return forms;
}

/** The words a name may hold when somebody looks for this one, the word itself first. */
export function wordsFor(typed: string): { readonly own: readonly string[]; readonly alike: readonly string[] } {
  const own = plainForms(typed);
  return { own, alike: [...new Set(own.flatMap((w) => SAME.get(w) ?? []))].filter((w) => !own.includes(w)) };
}

/** How well a word is found in a text: 1 as it is, less when only a word like it is there, 0 not at all. */
export function finds(typed: string, text: string): number {
  const { own, alike } = wordsFor(typed.toLowerCase());
  const t = text.toLowerCase();
  // Only the word itself may be a part of another. "no" is not in "knockback".
  if (own.some((w, i) => (i === 0 && w.length > 2 ? t.includes(w) : begins(t, w)))) return 1;
  return alike.some((w) => begins(t, w)) ? 0.6 : 0;
}
const begins = (text: string, word: string): boolean => text.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(word));

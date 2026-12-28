/** The lists that things kept in Limber are in. The program for AI apps reads this too. */
export const TABLES = ["motions", "characters", "shots", "pages", "skeletons", "poses", "marks", "paints"] as const;
export type Table = (typeof TABLES)[number];

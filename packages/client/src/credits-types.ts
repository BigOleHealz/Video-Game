/** The shape of credits-data.json, written by tools/assets/src/credits.ts. */
export interface CreditEntry {
  title: string;
  author: string;
  license: string;
  url: string;
  note?: string;
}
export interface CreditGroup {
  id: string;
  title: string;
  blurb?: string;
  entries: CreditEntry[];
}
export interface CreditsData {
  groups: CreditGroup[];
}

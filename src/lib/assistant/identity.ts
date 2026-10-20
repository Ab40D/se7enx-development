/**
 * NEXORA: the built-in assistant of the SE7ENX platform.
 *
 * Product name vs spoken name: "SE7ENX" is written with a 7 and is said either "Seven X" or
 * "Seven plus X". The user picks which one NEXORA *says* (speech synthesis); recognition accepts
 * both, plus the assistant's own name, as a way of addressing the assistant ("Seven X, turn off the
 * kitchen", "NEXORA, is the light on?"). Address phrases are removed before any number parsing,
 * so "Seven X" is never read as the value 7.
 */
import type { Locale } from "@/lib/i18n/core";

export const ASSISTANT_NAME = "NEXORA";
export const PRODUCT_NAME = "SE7ENX";

export const PRODUCT_ALIASES = ["seven-x", "seven-plus-x"] as const;
export type ProductAlias = (typeof PRODUCT_ALIASES)[number];
export const DEFAULT_ALIAS: ProductAlias = "seven-x";

const PRODUCT_SPOKEN: Record<ProductAlias, Record<Locale, string>> = {
  "seven-x": { en: "Seven X", fr: "Seven X", ar: "سِفِن إكس", dz: "سِفِن إكس" },
  "seven-plus-x": { en: "Seven plus X", fr: "Seven plus X", ar: "سِفِن بلس إكس", dz: "سِفِن بلس إكس" },
};
// Speech engines would spell the capitals letter by letter.
const ASSISTANT_SPOKEN: Record<Locale, string> = { en: "Nexora", fr: "Nexora", ar: "نِكسورا", dz: "نِكسورا" };

export function spokenProductName(alias: ProductAlias, locale: Locale): string {
  return PRODUCT_SPOKEN[alias][locale];
}

/** Text as it should be *spoken*: product and assistant names replaced by their pronunciation. */
export function forSpeech(text: string, locale: Locale, alias: ProductAlias = DEFAULT_ALIAS): string {
  return text.replace(/SE7ENX/g, PRODUCT_SPOKEN[alias][locale]).replace(/NEXORA/g, ASSISTANT_SPOKEN[locale]);
}

// --------------------------------------------------------------------------- addressing

/** Ways speech recognizers write the names (lower case; Arabic with and without hamza). */
const NAME_PATTERNS = [
  // the assistant
  "nexora",
  "nexorah",
  "nexoura",
  "nexorra",
  "nex ora",
  "نيكسورا",
  "نكسورا",
  "نيكسوره",
  "نِكسورا",
  // the product, "Seven plus X" before "Seven X" (longest first)
  "seven plus x",
  "seven plus ex",
  "seven plus ix",
  "7 plus x",
  "7\\+x",
  "sept plus x",
  "seven x",
  "seven ex",
  "seven ix",
  "seven iks",
  "sevenx",
  "se7enx",
  "se7en x",
  "7 x",
  "7x",
  "sept x",
  "سفن بلس إكس",
  "سفن بلس اكس",
  "سيفن بلس إكس",
  "سيفن بلس اكس",
  "سفن إكس",
  "سفن اكس",
  "سيفن إكس",
  "سيفن اكس",
  "سِفِن إكس",
  "سِفِن بلس إكس",
];
const LEAD = ["hey", "hi", "ok", "okay", "hello", "salut", "dis", "bonjour", "يا", "اهلا", "أهلا", "مرحبا", "سلام"];
const PUNCT = "[\\s,.!?:;،؟؛-]";
const names = NAME_PATTERNS.map((n) => n.replace(/ /g, "\\s+")).join("|");
const HEAD = new RegExp(`^\\s*(?:(?:${LEAD.join("|")})${PUNCT}+)?(?:${names})(?=${PUNCT}|$)${PUNCT}*`, "iu");
const TAIL = new RegExp(`${PUNCT}+(?:${names})${PUNCT}*$`, "iu");

export interface Addressed {
  /** the request without the address phrase */
  text: string;
  /** true when the user addressed NEXORA / SE7ENX by name */
  addressed: boolean;
}

/** Removes "NEXORA," / "Seven X," / "hey Seven plus X" at the start (or end) of a request. */
export function stripAddress(input: string): Addressed {
  let text = input;
  let addressed = false;
  const head = HEAD.exec(text);
  if (head) {
    text = text.slice(head[0].length);
    addressed = true;
  }
  const tail = TAIL.exec(text);
  if (tail && tail.index > 0) {
    text = text.slice(0, tail.index);
    addressed = true;
  }
  return { text: text.trim(), addressed };
}

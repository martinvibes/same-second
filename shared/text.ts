// Text someone typed, made safe to show to others. Nicknames and what a room looks up share these rules.
export function cleanText(typed: string): string {
  return typed.replace(/\s/g, " ")
    .replace(/[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "") // controls and text direction
    .replace(/ +/g, " ").trim().normalize("NFC");
}

// What a reader can see of it: zero-width characters, fillers and the empty Braille cell don't show.
// Only for comparing. The text itself keeps them, because emoji made of several parts need them.
export function visibleText(text: string): string {
  return cleanText(text.replace(/[\p{Default_Ignorable_Code_Point}\u2800]/gu, ""));
}

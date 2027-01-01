/**
 * The guidance chat is planned, not available. Copy that mentions it must say
 * so, and must not promise unlimited use, mention a limit, or claim a trained
 * or specialised model. As a service it has only its name; the list shows
 * "Coming soon" beside it (docs/decisions/0026-one-list-of-services.md). So does its card
 * on the homepage, which has a heading of its own (0039; Index.look.test.tsx checks the card).
 */
import { describe, expect, it } from "vitest";
import { en } from "./en";
import { ro } from "./ro";

function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

describe.each([
  { language: "English", copy: en, name: "AI chat", heading: "Ask the AI chat", soon: /coming soon/i },
  { language: "Romanian", copy: ro, name: "Chat cu AI", heading: "Întrebi chatul AI", soon: /în curând/iu },
])("guidance chat copy in $language", ({ copy, name, heading, soon }) => {
  it("has the name of the service, or says that the chat is coming soon, everywhere it is mentioned", () => {
    const mentions = strings(copy).filter((text) => /\bchat\b/i.test(text));
    expect(mentions).toContain(name);
    expect(mentions.filter((text) => text !== name && text !== heading && !(text.includes(name) && soon.test(text)))).toEqual([]);
  });
});

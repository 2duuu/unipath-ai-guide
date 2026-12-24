/**
 * The guidance chat is planned, not available. Copy that mentions it must say
 * so, and must not promise unlimited use, mention a limit, or claim a trained
 * or specialised model.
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
  { language: "English", copy: en, label: "AI guidance chat (coming soon)" },
  { language: "Romanian", copy: ro, label: "Chat de orientare cu AI (în curând)" },
])("guidance chat copy in $language", ({ copy, label }) => {
  it("uses the same honest label everywhere the chat is mentioned", () => {
    const mentions = strings(copy).filter((text) => /\bchat\b/i.test(text));
    expect(mentions).toEqual(Array(6).fill(label));
  });
});

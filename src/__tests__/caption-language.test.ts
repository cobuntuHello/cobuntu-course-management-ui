/*
 * The caption language picker's options and question.
 *
 * The language used to be typed into window.prompt. It is now chosen from the
 * shared Select in the lesson sheet: the option names come from
 * Intl.DisplayNames in the author's locale, and the visible question is the
 * first sentence of the existing `captionLanguagePrompt` message (the second
 * sentence told the author to type a code, which a picker makes wrong).
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  CAPTION_LANGUAGES,
  captionLanguageOptions,
  captionLanguageQuestion,
} from "../components/CourseBuilder.client";

describe("captionLanguageOptions", () => {
  it("leads with English, the default, and offers every language once", () => {
    const opts = captionLanguageOptions("en");
    expect(opts[0]).toEqual({ value: "en", label: "English" });
    expect(opts.map((o) => o.value).sort()).toEqual([...CAPTION_LANGUAGES].sort());
  });

  it("names the languages in the author's own language, capitalised", () => {
    const opts = captionLanguageOptions("pt-PT");
    // DisplayNames gives "inglês"; a list item leads with a capital.
    expect(opts[0]!.label).toBe("Inglês");
    expect(opts.find((o) => o.value === "pt-BR")!.label).toMatch(/^Português/);
  });

  it("sorts everything after English by its name, for type-ahead", () => {
    const rest = captionLanguageOptions("en").slice(1).map((o) => o.label);
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, "en")));
  });

  it("falls back to the codes on a locale Intl cannot use", () => {
    const opts = captionLanguageOptions("not a locale!!");
    expect(opts[0]!.value).toBe("en");
    expect(opts).toHaveLength(CAPTION_LANGUAGES.length);
    for (const o of opts) expect(o.label.length).toBeGreaterThan(0);
  });
});

describe("captionLanguageQuestion", () => {
  /* The exact messages the apps ship today, one per punctuation style. */
  it.each([
    ["What language are these captions in? Use a short code like en or pt-PT.", "What language are these captions in?"],
    ["¿En qué idioma están estos subtítulos? Usa un código corto como es o en.", "¿En qué idioma están estos subtítulos?"],
    ["Dans quelle langue sont ces sous-titres ? Utilisez un code court comme fr ou en.", "Dans quelle langue sont ces sous-titres ?"],
    ["Σε ποια γλώσσα είναι αυτοί οι υπότιτλοι; Χρησιμοποίησε σύντομο κωδικό, π.χ. el ή en.", "Σε ποια γλώσσα είναι αυτοί οι υπότιτλοι;"],
    ["この字幕の言語は？ ja や en のような短いコードで入力してください。", "この字幕の言語は？"],
    ["这些字幕是什么语言？请填写像 zh 或 en 这样的简短代码。", "这些字幕是什么语言？"],
  ])("keeps only the question of %s", (prompt, question) => {
    expect(captionLanguageQuestion(prompt)).toBe(question);
  });

  it("shows a message with no question mark whole", () => {
    expect(captionLanguageQuestion("Caption language")).toBe("Caption language");
  });
});

describe("the builder asks through the page, never a browser dialog", () => {
  const src = readFileSync(join(__dirname, "..", "components", "CourseBuilder.client.tsx"), "utf8");
  it("calls no window.prompt / confirm / alert and renders no native <select>", () => {
    // Comments may mention them; code may not.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/window\.(prompt|confirm|alert)\s*\(/);
    expect(code).not.toMatch(/<select\b/);
  });
});

import { describe, it, expect } from "vitest";
import { lightLook } from "@cobuntu/management-ui-shared";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/*
 * T-531: the course builder's windows (lesson, quiz, assignment, descriptions, remove)
 * take the approved clean-look window inside the creation wizard. The look is a
 * stylesheet plus class hooks on the shared modal, so what is worth pinning is that the
 * hooks exist and that the rules stay scoped to the wizard and brand-free.
 */
const read = (f: string) => readFileSync(join(__dirname, "..", "components", f), "utf8");
const modal = read("BuilderModal.client.tsx");
const builder = read("CourseBuilder.client.tsx");
const css = builder.slice(builder.indexOf("const CB2_CSS = `"), builder.indexOf("`;", builder.indexOf("const CB2_CSS = `")));
// Read as a light community sees it: the colours are names now, with these values as fallbacks (ENG-006).
const winRules = lightLook(css.slice(css.indexOf("/* Windows (lesson, quiz")));

describe("course builder windows, clean look (T-531)", () => {
  it("the shared modal carries a hook for every part the look styles", () => {
    for (const hook of ["cb2-win ", "cb2-win-head", "cb2-win-well", "cb2-win-title", "cb2-win-sub", "cb2-win-body", "cb2-win-foot", "cb2-btn cb2-btn--${tone}", "cb2-choice"]) {
      expect(modal).toContain(hook);
    }
    expect(builder).toContain("cb2-set-t");
    expect(builder).toContain("cb2-set-s");
  });

  it("every window rule is scoped to the wizard, so /manage keeps its refined look", () => {
    const rules = [...winRules.matchAll(/(^|\n)([^{}\n/][^{}]*)\{/g)].map((m) => m[2].trim()).filter((p) => !p.startsWith("@"));
    expect(rules.length).toBeGreaterThan(15);
    expect(rules.filter((r) => !r.split(",").every((sel) => sel.trim().startsWith(".cw2-clean")))).toEqual([]);
  });

  it("is white label: no brand colour is read, and no Tailwind arbitrary class is written as a selector", () => {
    expect(winRules).not.toMatch(/var\(--brand/);
    expect(winRules).not.toMatch(/\.text-\\?\[/);
  });

  it("[ENG-007] the main button and what is picked wear the community's colour, by name", () => {
    expect(builder).toMatch(/\.cb2-btn--primary\{background:var\(--mg-fill,/);
    expect(builder).toMatch(/\.cb2-addcard--primary\{[^}]*background:var\(--mg-fill,/);
    expect(builder).toMatch(/\.cb2-choice\[aria-checked=true\]\{border:2px solid var\(--mg-edge,/);
  });

  it("the destructive confirm is ink, never the community's colour: it is not the way forward", () => {
    expect(winRules).toMatch(/\.cb2-btn--danger[^}]*background:linear-gradient\(180deg,#2c2c31,#18181b\)/);
  });
});

import * as React from "react";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { ModalIconWell } from "../components/BuilderModal.client";

/*
 * Every window leads with an icon (refined look): a grey well beside the title
 * says at a glance what the window is about, without badges or tints.
 */
const SRC = resolve(process.cwd(), "src");
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "__tests__" ? [] : files(p);
    return /\.tsx$/.test(name) ? [p] : [];
  });
}

/** Each sheet opening tag, read to the `>` at brace depth 0. */
function openingTags(src: string): Array<{ text: string; line: number }> {
  const out: Array<{ text: string; line: number }> = [];
  const re = /<(BuilderModal|ModalSheet)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let depth = 0;
    let i = m.index + m[0].length;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    out.push({ text: src.slice(m.index, i), line: src.slice(0, m.index).split("\n").length });
  }
  return out;
}

describe("course windows carry an icon", () => {
  it("every titled BuilderModal / ModalSheet passes icon", () => {
    const missing: string[] = [];
    for (const f of files(SRC)) {
      const src = readFileSync(f, "utf8");
      for (const tag of openingTags(src)) {
        if (/\btitle=/.test(tag.text) && !/\bicon=/.test(tag.text)) missing.push(`${relative(SRC, f)}:${tag.line}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("the well is a 40px round circle mixed from the text colour", () => {
    const { container } = render(<ModalIconWell><svg /></ModalIconWell>);
    const well = container.firstElementChild as HTMLElement;
    expect(well.className).toContain("h-10 w-10");
    expect(well.className).toContain("rounded-full");
    // happy-dom drops color-mix() from a live style, so read the source for the mix.
    const src = readFileSync(join(SRC, "components/BuilderModal.client.tsx"), "utf8");
    expect(src).toContain('background: "color-mix(in srgb, currentColor 10%, transparent)"');
  });
});

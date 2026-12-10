import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * The refined look guard. Cobuntu's manage pages, windows and create wizards
 * read calm and precise: hairline borders, flat surfaces, nothing tilted. The
 * gamified layer they replaced (3D bottom edges, hard offset shadows, tilted
 * badges) crept in one component at a time, so this scans every source file
 * for the three shapes that made it and names the offending line.
 *
 * Allowed on purpose: chevrons and donut rings (rotate 90/180 or an SVG
 * `rotate(-90 ...)`), the celebration keyframes (confetti spins), and a 1px
 * inset shadow.
 */
const SRC = resolve(process.cwd(), "src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "__tests__" ? [] : files(p);
    return /\.(ts|tsx|css)$/.test(name) ? [p] : [];
  });
}

const RULES: Array<{ name: string; re: RegExp }> = [
  // `0 4px 0 #x`: a shadow with no blur, the raised 3D edge.
  { name: "hard offset shadow", re: /(?:box-?shadow:\s*["'`]?|shadow-\[)0[ _][2-9](?:\.\d+)?px[ _]0(?:[ _]|\b)(?!\d)/i },
  // A thick bottom edge on a card or button.
  { name: "thick bottom edge", re: /border-bottom(?:-width)?:\s*[3-6]px|\bborder-b-(?:[3-6]|\[[3-6]px\])(?=["'`\s])|borderBottomWidth:\s*[3-6]\b/ },
  // A small tilt (badges, tiles, cards). Not inside @keyframes.
  { name: "tilt", re: /(?<!@keyframes[^\n]*)transform:\s*["'`]?rotate\(-?(?:[1-9]|1\d)(?:\.\d+)?deg\)|(?<![\w-])-?rotate-(?:1|2|3|6|12)(?=["'`\s])/ },
];

describe("refined look", () => {
  const all = files(SRC);

  it("scans the package's sources", () => {
    expect(all.length).toBeGreaterThan(20);
  });

  for (const { name, re } of RULES) {
    it(`has no ${name}`, () => {
      const hits: string[] = [];
      for (const f of all) {
        readFileSync(f, "utf8").split("\n").forEach((line, i) => {
          if (/^\s*@keyframes/.test(line)) return;
          if (re.test(line)) hits.push(`${relative(SRC, f)}:${i + 1}  ${line.trim().slice(0, 140)}`);
        });
      }
      expect(hits).toEqual([]);
    });
  }
});

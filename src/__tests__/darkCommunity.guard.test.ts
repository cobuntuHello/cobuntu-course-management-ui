import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND_COLOURS, NAMED_COLOURS, findFixedColours, findUnmarkedWindows } from "@cobuntu/management-ui-shared";

/*
 * [ENG-006] The syllabus editor was unreadable on a dark community: white
 * boxes under white text, dark text on a dark page, because the colours were
 * fixed. A colour here is a NAME with its light value as fallback; the shared
 * package's src/theme/namedColours.ts has the list and the rule.
 */
const SRC = resolve(process.cwd(), "src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "__tests__" ? [] : files(p);
    return /\.(ts|tsx|css)$/.test(name) ? [p] : [];
  });
}

describe("[ENG-006] readable on a dark community", () => {
  const all = files(SRC).map((f) => ({ file: relative(SRC, f), source: readFileSync(f, "utf8") }));

  it("no fixed near-black text and no fixed near-white fill", () => {
    const hits = all.flatMap(({ file, source }) => findFixedColours(source).map((h) => `${file}:${h.line}  ${h.found}`));
    expect(hits, "Name the colour, or say why it must stay with a `fixed-colour:` comment").toEqual([]);
  });

  it("every name is one the community app sets, with its light value", () => {
    // Set by the shared manage root from the names themselves (manageDepth.ts).
    const local = new Set(["--mg-surf", "--mg-raised", "--mg-raised-h", "--mg-sunk", "--mg-well", "--mg-hair"]);
    const problems = all.flatMap(({ file, source }) =>
      [...source.matchAll(/var\((--mg-[a-z0-9-]+)\s*([,)])/g)]
        .filter((m) => !local.has(m[1]!) && (!(m[1]! in NAMED_COLOURS || m[1]! in BRAND_COLOURS) || m[2] !== ","))
        .map((m) => `${file}: ${m[0]}`),
    );
    expect([...new Set(problems)]).toEqual([]);
  });
});

describe("[ENG-007] a window stands out from a dark page", () => {
  // On a black community a window was black on black. The markers are how the
  // community app lifts it; the shared package's src/theme/windows.ts has the rule.
  it("every window and the layer behind it are marked", () => {
    const hits = files(SRC)
      .filter((f) => f.endsWith(".tsx"))
      .flatMap((f) => findUnmarkedWindows(readFileSync(f, "utf8")).map((h) => `${relative(SRC, f)}:${h.line}  ${h.found}`));
    expect(hits, "Mark the window, or say why it is not one with a `not-a-window:` comment").toEqual([]);
  });
});

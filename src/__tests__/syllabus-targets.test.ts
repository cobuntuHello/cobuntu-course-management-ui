/*
 * The v2 syllabus look (T-452) kept its tap targets and its "pressable" rules.
 *
 * The restyle was looks only. Two things slipped while the classes changed:
 *
 *   - a lesson row's drag handle went from 36px wide on a phone to the 24px
 *     slot the drawing gives the glyph. It is the only way to drag a lesson,
 *     so it keeps the 36x44 target and gives the extra width back with a
 *     negative margin, which leaves the glyph exactly where it is drawn;
 *   - the compact "Add lessons" card became the v2 add card (cb2-add), whose
 *     hover lift is a stylesheet rule, so it lifted and tilted even while a
 *     drop was running and the card could not be pressed.
 *
 * Source-level, like learning-authoring's checks: jsdom has no layout, so a
 * render could not measure either.
 */

import { describe, it, expect } from "vitest";
import { lightLook } from "@cobuntu/management-ui-shared";
import { readFileSync } from "fs";
import { join } from "path";

// Read as a light community sees it: the colours are names now, with these values as fallbacks (ENG-006).
const src = lightLook(readFileSync(join(__dirname, "..", "components", "CourseBuilder.client.tsx"), "utf8"));

describe("the lesson drag handle", () => {
  it("is 44px tall and 36px wide at every width", () => {
    expect(src).toMatch(/className="cb2-grip -mx-1\.5 grid h-11 w-9 shrink-0 cursor-grab/);
    // Not the 24px-wide button the restyle shipped.
    expect(src).not.toMatch(/className="cb2-grip grid h-11 w-6 /);
  });
});

describe("the compact add-lessons card", () => {
  it("does not lift or tilt while it cannot be pressed", () => {
    expect(src).toContain(".cb2-add[data-disabled]:hover{transform:none;border-color:rgba(21,21,21,.16)}");
    // The refined look has no hover lift or tilt at all.
    expect(src).not.toMatch(/\.cb2-add:hover\{[^}]*transform/);
    expect(src).toContain(".cb2-add[data-disabled]:hover .cb2-bub{transform:none}");
    expect(src).toContain('data-disabled={disabled ? "" : undefined}');
  });
});

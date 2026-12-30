/**
 * Every window looks the same at its edges: the icon well and title with the
 * X in the header row, and right-aligned h-10 footer buttons where the
 * secondary is a MUTED FILL. And the lesson window keeps its approved layout:
 * one list of settings, the video on a card, "Move to module" in the body,
 * Remove on the left (muted, red words) and Close on the right.
 */
import { describe, it, expect } from "vitest";
import { lightLook } from "@cobuntu/management-ui-shared";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");
const modal = src("components/BuilderModal.client.tsx");
const sheet = src("components/ModalSheet.tsx");
// Read as a light community sees it: the colours are names now, with these values as fallbacks (ENG-006).
const builder = lightLook(src("components/CourseBuilder.client.tsx"));

describe("the header", () => {
  it("puts the X in the header row, not floating over the corner", () => {
    expect(modal).toContain("showDesktopClose={false}");
    expect(modal).toContain("<ModalCloseX onClick={onClose} label={closeLabel} />");
    expect(sheet).toContain("<ModalCloseX onClick={close}");
  });

  it("titles every window in the body font at 15px, not the display face", () => {
    expect(modal).toContain('m-0 text-[15px] font-semibold leading-snug"');
    expect(modal).not.toContain('style={{ fontFamily: "var(--heading-font)" }}');
    expect(sheet).not.toContain('fontFamily: "var(--heading-font)"');
  });
});

describe("the footer buttons", () => {
  it("are h-10 and never stretched", () => {
    expect(modal).toContain("inline-flex h-10 items-center justify-center gap-1.5");
    expect(sheet).not.toContain("flex-1 cursor-pointer");
  });

  it("have a muted-red Remove that only opens the red confirm", () => {
    expect(modal).toContain('tone === "dangerMuted"');
    expect(builder).toContain('tone="dangerMuted"');
  });

  it("all sit on the right: nothing pinned left with mr-auto", () => {
    expect(modal).toContain("flex flex-wrap items-center justify-end gap-2");
    expect(builder).not.toContain('<span className="mr-auto">');
  });
});

describe("the lesson window", () => {
  it("lists its settings as one group", () => {
    expect(builder).toContain('<div className="cb2-group">');
    expect(builder).toContain(".cb2-group{border:1px solid rgba(21,21,21,.12)");
  });

  it("moves 'Move to module' out of the footer into the body", () => {
    const body = builder.indexOf("cb2-group mt-3 flex min-w-0 items-center");
    const footer = builder.indexOf("<ModalFooter>", body);
    expect(body).toBeGreaterThan(-1);
    expect(footer).toBeGreaterThan(body);
  });

  it("makes Replace a secondary, not a dark button", () => {
    expect(builder).not.toContain("bg-zinc-900 px-2.5 py-1.5 text-[11.5px] font-semibold text-white");
  });
});

/*
 * The page behind the builder's sheets stays put, on iOS Safari too.
 *
 * Both shells used to set `document.body.style.overflow = "hidden"` on their
 * own. iOS Safari ignores that for touch scrolling, so on a phone the page kept
 * scrolling under every sheet; and each shell restored "the previous overflow"
 * it had saved, so two open at once (a sheet over the lesson dialog) restored
 * a stale value when closed out of order. They now take the shared
 * useScrollLock, which pins the body with position:fixed and ref-counts the
 * lock across every popup on the page.
 */

import { describe, it, expect } from "vitest";
import { act, render } from "@testing-library/react";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { scrollLockCount } from "@cobuntu/management-ui-shared";
import { BottomSheet } from "../components/BottomSheet";
import { ModalSheet } from "../components/ModalSheet";

/* ModalSheet mounts on open and unmounts after its close animation. */
const settle = () => act(() => new Promise((r) => setTimeout(r, 300)));

describe("BottomSheet", () => {
  it("pins the body while open and lets go on close", () => {
    const { rerender } = render(
      <BottomSheet open onClose={() => {}} ariaLabel="sheet">
        <p>body</p>
      </BottomSheet>,
    );
    expect(scrollLockCount()).toBe(1);
    // position:fixed is what stops iOS Safari; overflow alone did not.
    expect(document.body.style.position).toBe("fixed");
    expect(document.body.style.overflow).toBe("hidden");

    rerender(
      <BottomSheet open={false} onClose={() => {}} ariaLabel="sheet">
        <p>body</p>
      </BottomSheet>,
    );
    expect(scrollLockCount()).toBe(0);
    expect(document.body.style.position).toBe("");
    expect(document.body.style.overflow).toBe("");
  });
});

describe("ModalSheet", () => {
  it("pins the body while mounted and lets go once it has closed", async () => {
    const { rerender } = render(
      <ModalSheet open onClose={() => {}} title="Sheet">
        <p>body</p>
      </ModalSheet>,
    );
    await settle();
    expect(scrollLockCount()).toBe(1);
    expect(document.body.style.position).toBe("fixed");

    rerender(
      <ModalSheet open={false} onClose={() => {}} title="Sheet">
        <p>body</p>
      </ModalSheet>,
    );
    await settle();
    expect(scrollLockCount()).toBe(0);
    expect(document.body.style.position).toBe("");
  });
});

describe("a ModalSheet over a BottomSheet", () => {
  it("keeps the page locked until the LAST one closes, whatever the order", async () => {
    const view = (bottom: boolean, modal: boolean) => (
      <>
        <BottomSheet open={bottom} onClose={() => {}} ariaLabel="sheet">
          <p>under</p>
        </BottomSheet>
        <ModalSheet open={modal} onClose={() => {}} title="Over">
          <p>over</p>
        </ModalSheet>
      </>
    );
    const { rerender } = render(view(true, true));
    await settle();
    expect(scrollLockCount()).toBe(2);

    // The one underneath closes first: the old per-shell restore unlocked the
    // page here while the other sheet was still up.
    rerender(view(false, true));
    await settle();
    expect(scrollLockCount()).toBe(1);
    expect(document.body.style.position).toBe("fixed");

    rerender(view(false, false));
    await settle();
    expect(scrollLockCount()).toBe(0);
    expect(document.body.style.position).toBe("");
    expect(document.body.style.overflow).toBe("");
  });
});

describe("no hand-rolled scroll lock is left in the package", () => {
  it("nothing writes body overflow directly", () => {
    const dir = join(__dirname, "..", "components");
    for (const f of readdirSync(dir).filter((n) => /\.tsx?$/.test(n))) {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src, f).not.toMatch(/body\.style\.overflow\s*=/);
    }
  });
});

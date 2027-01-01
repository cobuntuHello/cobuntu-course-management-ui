/**
 * The section / lesson description editor fills its sheet and keeps its
 * buttons in the editor's own bottom row, next to the character counter,
 * matching the event and product description dialogs. Save still hands back
 * trimmed markdown, or null when nothing was written.
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "./en.json";
import { loadDescriptionEditor, rewriteDescription } from "@cobuntu/management-ui-shared/testing/descriptionEditor.ts";
import { DescriptionEditor } from "../components/CourseBuilder.client";

beforeAll(() => loadDescriptionEditor());

function renderEditor(value: string | null = "Old notes") {
  const onSave = vi.fn();
  const onCancel = vi.fn();
  const utils = render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <DescriptionEditor value={value} placeholder="Describe this lesson" onCancel={onCancel} onSave={onSave} />
    </NextIntlClientProvider>,
  );
  return { ...utils, onSave, onCancel };
}

describe("DescriptionEditor (course builder)", () => {
  it("puts Cancel and Save in the same row as the counter", () => {
    renderEditor();
    const save = screen.getByRole("button", { name: "Save" });
    const row = save.parentElement!.parentElement!;
    // The shared editor's cap: 2000 for events, products and courses alike
    // (1000 was the old pmui 0.71 editor this test was written against).
    expect(row.textContent).toContain("9 / 2000");
    expect(row.contains(screen.getByRole("button", { name: "Cancel" }))).toBe(true);
  });

  it("Save hands back trimmed markdown; an empty draft saves as null", () => {
    const { onSave } = renderEditor();
    act(() => { rewriteDescription("  New notes  "); });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenLastCalledWith("New notes");
    act(() => { rewriteDescription("   "); });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenLastCalledWith(null);
  });

  it("Cancel leaves without saving", () => {
    const { onSave, onCancel } = renderEditor();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("plainSnippet (the description row's preview)", () => {
  it("shows a mention as @Name and drops an image", async () => {
    const { plainSnippet } = await import("../components/CourseBuilder.client");
    expect(plainSnippet("Meet @[Stella Marie Viereck](user:bb05b515_x).\n![](https://x.test/a.png)\nBring water."))
      .toBe("Meet @Stella Marie Viereck. Bring water.");
  });

  it("leaves no markdown marks behind", async () => {
    const { plainSnippet } = await import("../components/CourseBuilder.client");
    expect(plainSnippet("## Week one\n- Layout, **timing** and _details_")).toBe("Week one Layout, timing and details");
  });
});

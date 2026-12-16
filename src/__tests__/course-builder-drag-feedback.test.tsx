/*
 * What the outline LOOKS like while a lesson is being dragged (T-452).
 *
 * The drag itself is covered by course-builder-cross-module-drag: same harness
 * here, for the same reason (the DOM in a test has no layout, so dnd-kit's own
 * collision maths cannot run). The handlers the builder gave its DndContext
 * are driven directly, and what is asserted is the feedback the author sees:
 *
 *   - the row in the air is LIFTED, not faded (it used to drop to 60% opacity
 *     and read as disabled);
 *   - the module it would land in is highlighted;
 *   - a module with no rows says it can take one;
 *   - all of it stops the moment the row is let go or the drag is cancelled.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, cleanup, within, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "./en.json";
import type { CourseLesson, CourseSection } from "../lib/api-learning";

const dnd = vi.hoisted(() => ({ props: null as null | Record<string, any> }));
vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>();
  const { createElement } = await import("react");
  return {
    ...actual,
    DndContext: (props: Record<string, any>) => {
      if (props.onDragOver) dnd.props = props;
      return createElement(actual.DndContext, props as any);
    },
  };
});

const moveLesson = vi.fn(async (_lessonId: string, _sectionId: string, _lessonIds: string[]) => undefined);
const getCourseContentClient = vi.fn(async (_tag: string, _productId: string) => [] as CourseSection[]);

vi.mock("../lib/api-learning-authoring", () => ({
  createSection: vi.fn(),
  createLesson: vi.fn(),
  updateLesson: vi.fn(),
  deleteLesson: vi.fn(),
  uploadLessonMedia: vi.fn(),
  uploadCourseFile: vi.fn(),
  updateSection: vi.fn(),
  deleteSection: vi.fn(),
  deleteLessonMedia: vi.fn(),
  reorderSections: vi.fn(async () => undefined),
  reorderLessons: vi.fn(async () => undefined),
  moveLesson: (...a: Parameters<typeof moveLesson>) => moveLesson(...a),
  setPreviewBoundary: vi.fn(),
  linkLessonVideo: vi.fn(),
  getSyllabusVisibility: vi.fn(async () => ({ syllabusPublic: true })),
  setSyllabusVisibility: vi.fn(async () => ({ syllabusPublic: true })),
}));

vi.mock("../lib/api-learning-quizzes", () => ({
  createQuiz: vi.fn(),
  getQuizAsAuthor: vi.fn(),
  updateQuiz: vi.fn(),
  deleteQuiz: vi.fn(),
  createQuizQuestion: vi.fn(),
  deleteQuizQuestion: vi.fn(),
  reorderQuizQuestions: vi.fn(),
  updateQuizQuestion: vi.fn(),
  replaceQuizOptions: vi.fn(),
}));

vi.mock("../lib/api-learning", () => ({
  getCourseContentClient: (...a: Parameters<typeof getCourseContentClient>) =>
    getCourseContentClient(...a),
}));

// eslint-disable-next-line import/first
import { CourseBuilder } from "../components/CourseBuilder.client";

function lesson(id: string, title: string): CourseLesson {
  return {
    id, title, description: null, order: 0,
    isPreview: false, locked: false, quizId: null, media: [],
  } as unknown as CourseLesson;
}

function courseModule(id: string, title: string, lessons: CourseLesson[]): CourseSection {
  return { id, title, description: null, order: 0, lessons } as CourseSection;
}

const TWO_MODULES = () => [
  courseModule("sec-a", "Getting started", [lesson("a1", "Welcome lesson")]),
  courseModule("sec-b", "Going deeper", [lesson("b1", "Going further")]),
];

async function mount(sections: CourseSection[], messages: Record<string, unknown> = enMessages) {
  getCourseContentClient.mockResolvedValue(sections);
  render(
    <NextIntlClientProvider locale="en" messages={messages} onError={() => {}}>
      <CourseBuilder productId="prod-1" communityTag="pots" initialSections={sections} />
    </NextIntlClientProvider>,
  );
  await screen.findByDisplayValue(sections[0]!.title);
}

function card(title: string) {
  const el = screen.getByDisplayValue(title).closest<HTMLElement>('[class*="group/section"]');
  if (!el) throw new Error(`no card for ${title}`);
  return el;
}

/** The row's visible card: the tile inside the sortable <li>. */
function rowTile(title: string) {
  const li = screen.getByDisplayValue(title).closest("li");
  const tile = li?.querySelector<HTMLElement>(".cb2-row");
  if (!li || !tile) throw new Error(`no row for ${title}`);
  return { li, tile };
}

const box = (top: number, height = 40) => ({ top, height, left: 0, width: 320, bottom: top + height, right: 320 });
const active = (id: string, type: "lesson" | "section") => ({
  id, data: { current: { type } }, rect: { current: { initial: box(0), translated: box(0) } },
});
const over = (id: string, type: "lesson" | "section") => ({ id, data: { current: { type } }, rect: box(0), disabled: false });

const start = (a: ReturnType<typeof active>) => act(() => { dnd.props!.onDragStart({ active: a }); });
const hover = (a: ReturnType<typeof active>, o: ReturnType<typeof over>) =>
  act(() => { dnd.props!.onDragOver({ active: a, over: o, collisions: null, delta: { x: 0, y: 0 } }); });
const drop = (a: ReturnType<typeof active>, o: ReturnType<typeof over> | null) =>
  act(() => { dnd.props!.onDragEnd({ active: a, over: o, collisions: null, delta: { x: 0, y: 0 } }); });
const cancel = (a: ReturnType<typeof active>) =>
  act(() => { dnd.props!.onDragCancel({ active: a, over: null, collisions: null, delta: { x: 0, y: 0 } }); });

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  dnd.props = null;
});

describe("the row in the air", () => {
  it("is lifted, and not faded", async () => {
    await mount(TWO_MODULES());
    expect(rowTile("Welcome lesson").tile.classList.contains("cb2-row--lifted")).toBe(false);

    start(active("a1", "lesson"));

    const { li, tile } = rowTile("Welcome lesson");
    expect(tile.classList.contains("cb2-row--lifted")).toBe(true);
    // The old treatment: 60% opacity made the held row look disabled.
    expect(li.style.opacity).not.toBe("0.6");
    // Only the one being dragged.
    expect(rowTile("Going further").tile.classList.contains("cb2-row--lifted")).toBe(false);
  });

  it("settles back the moment it is let go, and when the drag is cancelled", async () => {
    await mount(TWO_MODULES());
    const row = active("a1", "lesson");
    start(row);
    drop(row, over("a1", "lesson"));
    expect(rowTile("Welcome lesson").tile.classList.contains("cb2-row--lifted")).toBe(false);

    start(row);
    cancel(row);
    expect(rowTile("Welcome lesson").tile.classList.contains("cb2-row--lifted")).toBe(false);
  });
});

describe("the module it would land in", () => {
  it("is its own module while the row has not left it", async () => {
    await mount(TWO_MODULES());
    start(active("a1", "lesson"));
    expect(card("Getting started").classList.contains("cb2-module--target")).toBe(true);
    expect(card("Going deeper").classList.contains("cb2-module--target")).toBe(false);
  });

  it("follows the row into another module, and lets go of the one it left", async () => {
    await mount(TWO_MODULES());
    const row = active("a1", "lesson");
    start(row);
    hover(row, over("b1", "lesson"));
    expect(card("Going deeper").classList.contains("cb2-module--target")).toBe(true);
    expect(card("Getting started").classList.contains("cb2-module--target")).toBe(false);
  });

  it("is nothing once the row is dropped, even while the save is in flight", async () => {
    let release: () => void = () => {};
    moveLesson.mockImplementationOnce(() => new Promise<undefined>((r) => { release = () => r(undefined); }));
    await mount(TWO_MODULES());
    const row = active("a1", "lesson");
    start(row);
    hover(row, over("b1", "lesson"));
    drop(row, over("a1", "lesson"));

    expect(card("Going deeper").classList.contains("cb2-module--target")).toBe(false);
    expect(card("Getting started").classList.contains("cb2-module--target")).toBe(false);
    await act(async () => { release(); });
    await waitFor(() => expect(moveLesson).toHaveBeenCalledTimes(1));
  });

  it("is never lit by a MODULE being dragged", async () => {
    await mount(TWO_MODULES());
    start(active("sec-b", "section"));
    expect(card("Getting started").classList.contains("cb2-module--target")).toBe(false);
    expect(card("Going deeper").classList.contains("cb2-module--target")).toBe(false);
  });
});

describe("an empty module mid-drag", () => {
  it("says it can take the row once its last one is dragged out", async () => {
    await mount(TWO_MODULES());
    expect(screen.queryByTestId("module-drop-hint")).toBeNull();

    const row = active("a1", "lesson");
    start(row);
    // Still in its own module: nothing is empty yet.
    expect(screen.queryByTestId("module-drop-hint")).toBeNull();

    hover(row, over("b1", "lesson"));
    const hint = within(card("Getting started")).getByTestId("module-drop-hint");
    expect(hint.textContent).toBe("Drop it here to move it into this module");
    // The header still counts, so it says how empty it now is.
    expect(within(card("Getting started")).getByText("No lessons")).toBeTruthy();
    expect(within(card("Going deeper")).queryByTestId("module-drop-hint")).toBeNull();
  });

  it("shows on a module that was empty to begin with, and goes when the drag ends", async () => {
    await mount([
      courseModule("sec-a", "PROFIT", []),
      courseModule("sec-b", "INCOME", [lesson("b1", "Your income streams")]),
    ]);
    const row = active("b1", "lesson");
    start(row);
    expect(within(card("PROFIT")).getByTestId("module-drop-hint")).toBeTruthy();

    cancel(row);
    expect(screen.queryByTestId("module-drop-hint")).toBeNull();
  });

  it("is a bare slot, never a key name, when the host app has no copy for it", async () => {
    /*
     * setup.ts resolves every useTranslations against this same en.json
     * object (the provider's `messages` are not what the components read), so
     * the key is taken out of THAT object for this test and put back after.
     */
    const builder = (enMessages as any).learning.builder;
    const copy = builder.dropIntoModule;
    delete builder.dropIntoModule;
    try {
      await mount([courseModule("sec-a", "PROFIT", []), courseModule("sec-b", "INCOME", [lesson("b1", "Streams")])]);
      start(active("b1", "lesson"));
      const hint = within(card("PROFIT")).getByTestId("module-drop-hint");
      expect(hint.textContent).toBe("");
    } finally {
      builder.dropIntoModule = copy;
    }
  });
});

describe("the module header on a phone", () => {
  /* The count used to be `hidden sm:inline`, so on a phone a module never
     said how many lessons it held. It now wraps under the title instead:
     still ONE element, present at every width. */
  it("keeps the lesson count in the DOM, as one element", async () => {
    await mount(TWO_MODULES());
    const counts = within(card("Getting started")).getAllByText("1 lesson");
    expect(counts).toHaveLength(1);
    expect(counts[0]!.className).not.toMatch(/\bhidden\b/);
    expect(counts[0]!.classList.contains("cb2-count")).toBe(true);
  });
});

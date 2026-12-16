/*
 * Dragging a lesson or a quiz from one module into another, in the real
 * builder.
 *
 * A pointer drag cannot be performed here: the DOM in a test has no layout, so
 * every box is 0x0 and dnd-kit's collision maths has nothing to measure. What
 * CAN be checked is everything the builder does with the answer. So the
 * outline's DndContext is the real one, wrapped only to keep a handle on the
 * props the builder gave it, and each test plays the events dnd-kit would
 * send - start, over, end - into those handlers. What is asserted is what the
 * author sees mid-drag (the row in its new module, the counts) and what is
 * saved on drop (one write, with the target module's whole order).
 *
 * The collision rule and the keyboard getter are the other half, and they are
 * the half that needs a real browser, where boxes have sizes.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "./en.json";
import type { CourseLesson, CourseSection } from "../lib/api-learning";

/*
 * The handlers the builder handed its outline DndContext, from the latest
 * render. Latest matters: they close over the mid-drag layout, so a test that
 * kept the first render's would be driving a drag that never moved.
 */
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
const reorderLessons = vi.fn(async (_sectionId: string, _lessonIds: string[]) => undefined);
const reorderSections = vi.fn(async (_productId: string, _sectionIds: string[]) => undefined);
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
  reorderSections: (...a: Parameters<typeof reorderSections>) => reorderSections(...a),
  reorderLessons: (...a: Parameters<typeof reorderLessons>) => reorderLessons(...a),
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

function lesson(id: string, title: string, over: Partial<CourseLesson> = {}): CourseLesson {
  return {
    id, title, description: null, order: 0,
    isPreview: false, locked: false, quizId: null, media: [], ...over,
  } as CourseLesson;
}

function courseModule(id: string, title: string, lessons: CourseLesson[]): CourseSection {
  return { id, title, description: null, order: 0, lessons } as CourseSection;
}

/* The client's own case: an empty module above one that holds the lesson. */
const PROFIT = () => courseModule("sec-a", "PROFIT", []);
const INCOME = () => courseModule("sec-b", "INCOME", [
  lesson("b1", "Your income streams (LIVE)"),
  lesson("b2", "Pricing your offer"),
]);

async function mount(sections: CourseSection[]) {
  getCourseContentClient.mockResolvedValue(sections);
  render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <CourseBuilder productId="prod-1" communityTag="pots" initialSections={sections} />
    </NextIntlClientProvider>,
  );
  await screen.findByDisplayValue(sections[0]!.title);
}

/** The card for a module, found by its title field. */
function card(title: string) {
  const el = screen.getByDisplayValue(title).closest<HTMLElement>('[class*="group/section"]');
  if (!el) throw new Error(`no card for ${title}`);
  return el;
}

const box = (top: number, height = 40) => ({ top, height, left: 0, width: 320, bottom: top + height, right: 320 });

function active(id: string, type: "lesson" | "section", translatedTop = 0) {
  return {
    id,
    data: { current: { type } },
    rect: { current: { initial: box(0), translated: box(translatedTop) } },
  };
}

function over(id: string, type: "lesson" | "section", top = 0) {
  return { id, data: { current: { type } }, rect: box(top), disabled: false };
}

/* Each event in its own act(), and the handlers re-read every time - see `dnd`. */
const start = (a: ReturnType<typeof active>) => act(() => { dnd.props!.onDragStart({ active: a }); });
const hover = (a: ReturnType<typeof active>, o: ReturnType<typeof over>) =>
  act(() => { dnd.props!.onDragOver({ active: a, over: o, collisions: null, delta: { x: 0, y: 0 } }); });
const drop = (a: ReturnType<typeof active>, o: ReturnType<typeof over> | null) =>
  act(() => { dnd.props!.onDragEnd({ active: a, over: o, collisions: null, delta: { x: 0, y: 0 } }); });

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  dnd.props = null;
});

describe("a lesson dragged into another module", () => {
  it("lands in an EMPTY module, and the save moves it there", async () => {
    await mount([PROFIT(), INCOME()]);
    expect(within(card("PROFIT")).getByText("No lessons")).toBeTruthy();

    const row = active("b1", "lesson");
    start(row);
    hover(row, over("sec-a", "section"));

    // Mid-drag the row already sits in PROFIT, and both headers count it there.
    expect(within(card("PROFIT")).getByDisplayValue("Your income streams (LIVE)")).toBeTruthy();
    expect(within(card("INCOME")).queryByDisplayValue("Your income streams (LIVE)")).toBeNull();
    expect(within(card("PROFIT")).getByText("1 lesson")).toBeTruthy();
    expect(within(card("INCOME")).getByText("1 lesson")).toBeTruthy();

    // What the server holds once it is saved: the re-read the builder does next.
    getCourseContentClient.mockResolvedValue([
      courseModule("sec-a", "PROFIT", [lesson("b1", "Your income streams (LIVE)")]),
      courseModule("sec-b", "INCOME", [lesson("b2", "Pricing your offer")]),
    ]);
    drop(row, over("b1", "lesson"));

    await waitFor(() => expect(moveLesson).toHaveBeenCalledWith("b1", "sec-a", ["b1"]));
    expect(moveLesson).toHaveBeenCalledTimes(1);
    expect(reorderLessons).not.toHaveBeenCalled();
    await waitFor(() => expect(getCourseContentClient.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect(within(card("PROFIT")).getByDisplayValue("Your income streams (LIVE)")).toBeTruthy();
    expect(within(card("PROFIT")).getByText("1 lesson")).toBeTruthy();
  });

  it("lands at a position among the rows already there", async () => {
    await mount([
      courseModule("sec-a", "Module A", [lesson("a1", "One"), lesson("a2", "Two")]),
      courseModule("sec-b", "Module B", [lesson("b1", "Three")]),
    ]);
    const row = active("b1", "lesson", 30);
    start(row);
    // Its middle (30 + 20) is above the middle of the row at 40 (40 + 20): before it.
    hover(row, over("a2", "lesson", 40));
    const titles = within(card("Module A")).getAllByRole("textbox").map((el) => (el as HTMLInputElement).value);
    expect(titles.filter((v) => ["One", "Two", "Three"].includes(v))).toEqual(["One", "Three", "Two"]);

    drop(row, over("b1", "lesson"));
    await waitFor(() => expect(moveLesson).toHaveBeenCalledWith("b1", "sec-a", ["a1", "b1", "a2"]));
  });

  it("moves a QUIZ the same way, since a quiz is a lesson row", async () => {
    await mount([
      courseModule("sec-a", "Module A", [lesson("a1", "One")]),
      courseModule("sec-b", "Module B", [lesson("q1", "End of module check", { quizId: "quiz-1" })]),
    ]);
    const row = active("q1", "lesson", 100);
    start(row);
    hover(row, over("a1", "lesson", 0));
    expect(within(card("Module A")).getByDisplayValue("End of module check")).toBeTruthy();
    // Quizzes are not lessons in the header's count.
    expect(within(card("Module A")).getByText("1 lesson")).toBeTruthy();

    drop(row, over("q1", "lesson"));
    await waitFor(() => expect(moveLesson).toHaveBeenCalledWith("q1", "sec-a", ["a1", "q1"]));
  });

  it("puts the row back where it was when the move is refused", async () => {
    moveLesson.mockRejectedValueOnce(new Error("nope"));
    await mount([PROFIT(), INCOME()]);
    const row = active("b1", "lesson");
    start(row);
    hover(row, over("sec-a", "section"));
    drop(row, over("sec-a", "section"));

    await waitFor(() => expect(moveLesson).toHaveBeenCalledWith("b1", "sec-a", ["b1"]));
    await waitFor(() =>
      expect(within(card("INCOME")).getByDisplayValue("Your income streams (LIVE)")).toBeTruthy());
    expect(within(card("PROFIT")).getByText("No lessons")).toBeTruthy();
  });

  it("writes nothing when it was dragged out and cancelled", async () => {
    await mount([PROFIT(), INCOME()]);
    const row = active("b1", "lesson");
    start(row);
    hover(row, over("sec-a", "section"));
    act(() => { dnd.props!.onDragCancel({ active: row, over: null, collisions: null, delta: { x: 0, y: 0 } }); });

    expect(within(card("INCOME")).getByDisplayValue("Your income streams (LIVE)")).toBeTruthy();
    expect(moveLesson).not.toHaveBeenCalled();
    expect(reorderLessons).not.toHaveBeenCalled();
  });
});

describe("what dragging already did keeps working", () => {
  it("reorders within a module with the same call the chevrons make", async () => {
    await mount([courseModule("sec-a", "Module A", [lesson("a1", "One"), lesson("a2", "Two"), lesson("a3", "Three")])]);
    const row = active("a1", "lesson");
    start(row);
    drop(row, over("a3", "lesson"));
    await waitFor(() => expect(reorderLessons).toHaveBeenCalledWith("sec-a", ["a2", "a3", "a1"]));
    expect(moveLesson).not.toHaveBeenCalled();
  });

  it("writes nothing for a lesson dropped where it started", async () => {
    await mount([courseModule("sec-a", "Module A", [lesson("a1", "One"), lesson("a2", "Two")])]);
    const row = active("a1", "lesson");
    start(row);
    drop(row, over("a1", "lesson"));
    expect(reorderLessons).not.toHaveBeenCalled();
    expect(moveLesson).not.toHaveBeenCalled();
  });

  it("still reorders modules from the module grip", async () => {
    await mount([PROFIT(), INCOME()]);
    const grip = active("sec-b", "section");
    start(grip);
    drop(grip, over("sec-a", "section"));
    await waitFor(() => expect(reorderSections).toHaveBeenCalledWith("prod-1", ["sec-b", "sec-a"]));
    expect(moveLesson).not.toHaveBeenCalled();
  });
});

/*
 * Assignments (T-520): the builder's "Add an assignment", the learner's view,
 * and the course's Submissions tab.
 *
 * What would fail silently if it broke:
 *   - "Add an assignment" must make an ASSIGNMENT (not a quiz) on a new lesson
 *     and open it, the same way "Add a quiz" does.
 *   - An assignment lesson's sheet edits the workbook and the mode, and shows
 *     no video slot: homework has nothing to watch.
 *   - "Make a copy" goes to Google's /copy page, and only for a Google link.
 *   - A file over 4 MB is refused before anything is uploaded.
 *   - Sending switches the view to what was sent, and tells the player.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "./en.json";
import type { CourseLesson, CourseLessonAssignment, CourseSection } from "../lib/api-learning";

const createLesson = vi.fn(async (_sectionId: string, _draft: { title: string }) => ({ id: "lesson-new" }));
const getCourseContentClient = vi.fn(async (_tag: string, _productId: string) => [] as CourseSection[]);
const createAssignment = vi.fn(async (_lessonId: string, _draft: unknown) => ({ id: "asg-1" }));
const updateAssignment = vi.fn(async (_id: string, _patch: unknown) => ({ id: "asg-1" }));
const submitAssignmentLink = vi.fn(async (_id: string, linkUrl: string) => ({
  id: "sub-1", linkUrl, file: null, submittedAt: "2026-12-15T21:40:00.000Z",
}));
const submitAssignmentFile = vi.fn();
const getCourseSubmissions = vi.fn();

vi.mock("../lib/api-learning-authoring", () => ({
  createSection: vi.fn(async () => ({ id: "sec-1" })),
  createLesson: (...a: Parameters<typeof createLesson>) => createLesson(...a),
  updateLesson: vi.fn(), deleteLesson: vi.fn(), uploadLessonMedia: vi.fn(), uploadCourseFile: vi.fn(),
  updateSection: vi.fn(), deleteSection: vi.fn(), deleteLessonMedia: vi.fn(), reorderSections: vi.fn(),
  reorderLessons: vi.fn(), moveLesson: vi.fn(), setPreviewBoundary: vi.fn(), linkLessonVideo: vi.fn(),
  getSyllabusVisibility: vi.fn(async () => ({ syllabusPublic: true })),
  setSyllabusVisibility: vi.fn(async () => ({ syllabusPublic: true })),
}));
vi.mock("../lib/api-learning-quizzes", () => ({
  createQuiz: vi.fn(), getQuizAsAuthor: vi.fn(), updateQuiz: vi.fn(), deleteQuiz: vi.fn(),
  createQuizQuestion: vi.fn(), deleteQuizQuestion: vi.fn(), reorderQuizQuestions: vi.fn(),
  updateQuizQuestion: vi.fn(), replaceQuizOptions: vi.fn(),
}));
vi.mock("../lib/api-learning", () => ({
  getCourseContentClient: (...a: Parameters<typeof getCourseContentClient>) => getCourseContentClient(...a),
}));
vi.mock("../lib/api-learning-assignments", async (orig) => ({
  ...(await orig<typeof import("../lib/api-learning-assignments")>()),
  createAssignment: (...a: Parameters<typeof createAssignment>) => createAssignment(...a),
  updateAssignment: (...a: Parameters<typeof updateAssignment>) => updateAssignment(...a),
  submitAssignmentLink: (...a: Parameters<typeof submitAssignmentLink>) => submitAssignmentLink(...a),
  submitAssignmentFile: (...a: unknown[]) => submitAssignmentFile(...a),
  getCourseSubmissions: (...a: unknown[]) => getCourseSubmissions(...a),
}));

// eslint-disable-next-line import/first
import { CourseBuilder } from "../components/CourseBuilder.client";
// eslint-disable-next-line import/first
import { AssignmentPlayer } from "../components/AssignmentPlayer.client";
// eslint-disable-next-line import/first
import { CourseSubmissions } from "../components/CourseSubmissions.client";
// eslint-disable-next-line import/first
import { googleCopyUrl } from "../lib/api-learning-assignments";

const DOC = "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit?usp=sharing";

function asg(over: Partial<CourseLessonAssignment> = {}): CourseLessonAssignment {
  return {
    id: "asg-1", mode: "SUBMIT", workbookUrl: DOC, workbookTitle: "Tu universo de talentos",
    hasWorkbook: true, submission: null, ...over,
  };
}

function lesson(over: Partial<CourseLesson> = {}): CourseLesson {
  return {
    id: "lesson-1", title: "TAREA DÍA 1", description: null, order: 0,
    isPreview: false, locked: false, quizId: null, media: [], ...over,
  } as CourseLesson;
}

function section(lessons: CourseLesson[]): CourseSection {
  return { id: "sec-1", title: "Día 1", description: null, order: 0, lessons } as CourseSection;
}

function withIntl(ui: React.ReactNode) {
  return <NextIntlClientProvider locale="en" messages={enMessages}>{ui}</NextIntlClientProvider>;
}

async function mountBuilder(sections: CourseSection[]) {
  getCourseContentClient.mockResolvedValue(sections);
  render(withIntl(<CourseBuilder productId="prod-1" communityTag="semillas" initialSections={sections} />));
  await screen.findByDisplayValue("Día 1");
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("googleCopyUrl", () => {
  it("turns a Docs, Sheets or Slides link into Google's copy page", () => {
    expect(googleCopyUrl(DOC)).toBe("https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/copy");
    expect(googleCopyUrl("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKl/edit"))
      .toBe("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKl/copy");
  });

  it("offers no copy for a published doc or any other link", () => {
    expect(googleCopyUrl("https://docs.google.com/document/d/e/2PACX-1vTPtU3Xu/pub")).toBeNull();
    expect(googleCopyUrl("https://example.com/workbook.pdf")).toBeNull();
    expect(googleCopyUrl(null)).toBeNull();
  });
});

describe("adding an assignment in the builder", () => {
  it("creates the lesson and its assignment, then opens it as an add", async () => {
    await mountBuilder([section([])]);
    getCourseContentClient.mockResolvedValue([
      section([lesson({ id: "lesson-new", title: "New assignment", assignment: asg({ workbookUrl: null, workbookTitle: null, hasWorkbook: false }) })]),
    ]);
    fireEvent.click(screen.getByText("Add an assignment"));

    await waitFor(() => expect(createAssignment).toHaveBeenCalledWith("lesson-new", {}));
    expect(createLesson).toHaveBeenCalledWith("sec-1", { title: "New assignment" });
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText("Add an assignment")).toBeTruthy();
    expect(within(dlg).getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("an assignment's sheet edits the workbook and the mode, and has no video slot", async () => {
    await mountBuilder([section([lesson({ assignment: asg() })])]);
    fireEvent.click(screen.getByRole("button", { name: "Edit assignment" }));
    const dlg = within(await screen.findByRole("dialog"));

    expect(dlg.getByTestId("assignment-panel")).toBeTruthy();
    expect(dlg.queryByText("Add video")).toBeNull();

    const link = dlg.getByLabelText("Workbook link");
    fireEvent.change(link, { target: { value: "https://example.com/new" } });
    fireEvent.blur(link);
    await waitFor(() => expect(updateAssignment).toHaveBeenCalledWith("asg-1", { workbookUrl: "https://example.com/new" }));

    fireEvent.click(dlg.getByRole("radio", { name: /They mark it as done/ }));
    await waitFor(() => expect(updateAssignment).toHaveBeenCalledWith("asg-1", { mode: "MARK_DONE" }));
  });
});

describe("the learner's assignment", () => {
  it("offers Make a copy for a Google Doc, pointing at Google's copy page", () => {
    render(withIntl(<AssignmentPlayer assignment={asg()} />));
    const copy = screen.getByRole("link", { name: /Make a copy/ });
    expect(copy.getAttribute("href")).toBe("https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/copy");
    expect(screen.getByRole("link", { name: /Open/ }).getAttribute("href")).toBe(DOC);
  });

  it("sends a link, then shows what was sent and tells the player", async () => {
    const onSubmitted = vi.fn();
    render(withIntl(<AssignmentPlayer assignment={asg()} onSubmitted={onSubmitted} />));
    fireEvent.change(screen.getByLabelText("Link to your copy"), { target: { value: " https://docs.google.com/my-copy " } });
    fireEvent.click(screen.getByRole("button", { name: "Submit assignment" }));

    await waitFor(() => expect(submitAssignmentLink).toHaveBeenCalledWith("asg-1", "https://docs.google.com/my-copy"));
    expect(await screen.findByText("Submitted")).toBeTruthy();
    expect(screen.getByText("https://docs.google.com/my-copy")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Replace what I sent" })).toBeTruthy();
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  });

  it("names the host in the steps, the button and the sent card", async () => {
    render(withIntl(<AssignmentPlayer assignment={asg()} hostName="Mare" />));
    expect(screen.getByText("Make your copy of the workbook")).toBeTruthy();
    expect(screen.getByText("Send your work to Mare")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("Link to your copy"), { target: { value: "https://docs.google.com/document/d/mine/edit" } });
    fireEvent.click(screen.getByRole("button", { name: "Send to Mare" }));
    expect(await screen.findByText("Sent to Mare")).toBeTruthy();
    expect(screen.getByText(/Lesson complete/)).toBeTruthy();
    expect(screen.queryByText("Make your copy of the workbook")).toBeNull();
  });

  it("keeps Send disabled until there is a link or a file", () => {
    render(withIntl(<AssignmentPlayer assignment={asg()} hostName="Mare" />));
    const sendBtn = screen.getByRole("button", { name: "Send to Mare" }) as HTMLButtonElement;
    expect(sendBtn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Link to your copy"), { target: { value: "https://x.example/doc" } });
    expect(sendBtn.disabled).toBe(false);
  });

  it("attaches a file from the paperclip in place of the link, and sends it", async () => {
    render(withIntl(<AssignmentPlayer assignment={asg()} />));
    expect(screen.getByRole("button", { name: "Attach a file instead" })).toBeTruthy();
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const pdf = new File(["x"], "mi-tarea.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [pdf] } });
    expect(screen.getByTestId("assignment-file-chip").textContent).toBe("mi-tarea.pdf");
    expect(screen.queryByLabelText("Link to your copy")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Submit assignment" }));
    await waitFor(() => expect(submitAssignmentFile).toHaveBeenCalledWith("asg-1", pdf));
  });

  it("a published Google Doc gets the Docs mark and Open, but no Make a copy", () => {
    const pub = "https://docs.google.com/document/d/e/2PACX-1vTPtU3Xu/pub";
    render(withIntl(<AssignmentPlayer assignment={asg({ workbookUrl: pub })} />));
    expect(screen.queryByRole("link", { name: /Make a copy/ })).toBeNull();
    expect(screen.getByText("Open the workbook")).toBeTruthy();
    expect(screen.getByText("Google Docs")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Open/ }).getAttribute("href")).toBe(pub);
  });

  it("refuses a file over 4 MB without uploading it", () => {
    render(withIntl(<AssignmentPlayer assignment={asg()} />));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const big = new File(["x"], "huge.pdf", { type: "application/pdf" });
    Object.defineProperty(big, "size", { value: 5 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [big] } });
    expect(screen.getByRole("alert").textContent).toMatch(/larger than 4 MB/);
    expect(submitAssignmentFile).not.toHaveBeenCalled();
  });

  it("has nothing to send when it is marked as done", () => {
    render(withIntl(<AssignmentPlayer assignment={asg({ mode: "MARK_DONE" })} />));
    expect(screen.queryByRole("button", { name: "Submit assignment" })).toBeNull();
  });

  it("on a free preview, shows the workbook but asks for the course instead of a form", () => {
    render(withIntl(<AssignmentPlayer assignment={asg({ canSubmit: false })} />));
    expect(screen.queryByRole("button", { name: "Submit assignment" })).toBeNull();
    expect(screen.getByTestId("assignment-preview-note").textContent).toBe("Get the course to send your work back.");
  });
});

describe("the Submissions tab", () => {
  it("lists each assignment with who sent what", async () => {
    getCourseSubmissions.mockResolvedValue({
      assignments: [{
        id: "asg-1", lessonId: "lesson-1", lessonTitle: "TAREA DÍA 1", sectionTitle: "Día 1", mode: "SUBMIT",
        submissions: [{
          id: "sub-1", linkUrl: "https://docs.google.com/x", file: null, submittedAt: "2026-12-15T21:40:00.000Z",
          learner: { id: "u1", name: "Ana Lopes", usertag: "ana", profileImage: null },
        }],
      }],
    });
    render(withIntl(<CourseSubmissions productId="prod-1" />));
    expect(await screen.findByText("TAREA DÍA 1")).toBeTruthy();
    expect(screen.getByText("Ana Lopes")).toBeTruthy();
    expect(screen.getByText("1 sent")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Open their link/ }).getAttribute("href")).toBe("https://docs.google.com/x");
  });

  it("explains itself on a course with no assignments", async () => {
    getCourseSubmissions.mockResolvedValue({ assignments: [] });
    render(withIntl(<CourseSubmissions productId="prod-1" />));
    expect(await screen.findByTestId("submissions-empty")).toBeTruthy();
  });
});

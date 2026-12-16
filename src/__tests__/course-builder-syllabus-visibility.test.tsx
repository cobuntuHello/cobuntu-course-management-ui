/*
 * "Visitors can see the syllabus" (T-524): one switch in the builder.
 *
 * What has to hold:
 *   - It reads the course's real setting before drawing a switch. A switch
 *     drawn from a guess could hide a syllabus by mistake, so a failed read
 *     shows no switch at all.
 *   - It sits inside the Free preview card once the course has a module, and
 *     on its own while the course is still empty (the wizard's first look).
 *   - A flip saves at once, says what visitors will see, and flips back when
 *     the save is refused.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "./en.json";

const getCourseContentClient = vi.fn();
const getSyllabusVisibility = vi.fn();
const setSyllabusVisibility = vi.fn();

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
  reorderSections: vi.fn(),
  reorderLessons: vi.fn(),
  moveLesson: vi.fn(),
  setPreviewBoundary: vi.fn(),
  linkLessonVideo: vi.fn(),
  getSyllabusVisibility: (...a: unknown[]) => getSyllabusVisibility(...a),
  setSyllabusVisibility: (...a: unknown[]) => setSyllabusVisibility(...a),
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
  getCourseContentClient: (...a: unknown[]) => getCourseContentClient(...a),
}));

// eslint-disable-next-line import/first
import { CourseBuilder } from "../components/CourseBuilder.client";

const ONE_LESSON = [{
  id: "s1", title: "Clay", description: null, order: 0,
  lessons: [{
    id: "l1", title: "Wedging", description: null, order: 0, isPreview: false, locked: false,
    quizId: null, quiz: null, assignment: null,
    media: [{ id: "m1", kind: "VIDEO", originalName: "a.mp4", mimeType: "video/mp4", fileSize: 1, durationSeconds: 600, order: 0, language: null }],
  }],
}];

function mount() {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <CourseBuilder productId="prod-1" communityTag="pbn" initialSections={[]} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  setSyllabusVisibility.mockImplementation(async (_id: string, next: boolean) => ({ syllabusPublic: next }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the syllabus visibility switch", () => {
  it("shows the course's real setting, on by default", async () => {
    getCourseContentClient.mockResolvedValue(ONE_LESSON);
    getSyllabusVisibility.mockResolvedValue({ syllabusPublic: true });
    mount();

    const sw = await screen.findByRole("switch", { name: "Visitors can see the syllabus" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Module and lesson titles are public. Lessons stay locked.")).toBeTruthy();
    expect(getSyllabusVisibility).toHaveBeenCalledWith("prod-1");
  });

  it("sits inside the Free preview card once there is a module", async () => {
    getCourseContentClient.mockResolvedValue(ONE_LESSON);
    getSyllabusVisibility.mockResolvedValue({ syllabusPublic: true });
    mount();

    const sw = await screen.findByRole("switch");
    const card = sw.closest(".cb2-panel") as HTMLElement;
    expect(card).toBeTruthy();
    expect(card.textContent).toContain("Free preview");
  });

  it("stands alone while the course is empty", async () => {
    getCourseContentClient.mockResolvedValue([]);
    getSyllabusVisibility.mockResolvedValue({ syllabusPublic: true });
    mount();

    const sw = await screen.findByRole("switch");
    const card = sw.closest(".cb2-panel") as HTMLElement;
    expect(card).toBeTruthy();
    expect(card.textContent).not.toContain("Free preview");
  });

  it("saves a flip at once and says what visitors will see", async () => {
    getCourseContentClient.mockResolvedValue(ONE_LESSON);
    getSyllabusVisibility.mockResolvedValue({ syllabusPublic: true });
    mount();

    fireEvent.click(await screen.findByRole("switch"));
    await waitFor(() => expect(setSyllabusVisibility).toHaveBeenCalledWith("prod-1", false));
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
    expect(screen.getByText(/^Off: visitors only see 1 module, 1 lesson and /)).toBeTruthy();
  });

  it("flips back when the save is refused", async () => {
    getCourseContentClient.mockResolvedValue(ONE_LESSON);
    getSyllabusVisibility.mockResolvedValue({ syllabusPublic: true });
    setSyllabusVisibility.mockRejectedValue(new Error("Not authorized"));
    mount();

    fireEvent.click(await screen.findByRole("switch"));
    await waitFor(() => expect(setSyllabusVisibility).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true"));
  });

  it("draws its track as an SVG, out of reach of the create form's switch CSS", async () => {
    // The app's themed create form paints every `[role="switch"] > span`
    // white !important (it styles the shadcn thumb). A span track vanished
    // in the wizard; nothing under this switch may be a direct span child.
    getCourseContentClient.mockResolvedValue(ONE_LESSON);
    getSyllabusVisibility.mockResolvedValue({ syllabusPublic: true });
    mount();

    const sw = await screen.findByRole("switch");
    expect(sw.querySelectorAll(":scope > span")).toHaveLength(0);
    // jsdom may not model `fill` on style; fall back to the raw attribute.
    const fillOf = () => {
      const rect = sw.querySelector('[data-testid="syllabus-switch-track"] rect') as SVGRectElement;
      return rect.style.getPropertyValue("fill") || rect.getAttribute("style") || "";
    };
    expect(fillOf()).toContain("--primary-btn-bg");

    fireEvent.click(sw);
    await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("false"));
    expect(fillOf()).toContain("128");
  });

  it("draws no switch when the setting cannot be read", async () => {
    getCourseContentClient.mockResolvedValue(ONE_LESSON);
    getSyllabusVisibility.mockRejectedValue(new Error("offline"));
    mount();

    await screen.findByText("Free preview");
    expect(screen.queryByRole("switch")).toBeNull();
  });
});

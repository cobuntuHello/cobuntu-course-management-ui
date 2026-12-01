/*
 * The outline arithmetic behind dragging a lesson, as plain data.
 *
 * The builder test next door drives the real component through its drag
 * handlers; this pins the rules those handlers lean on, case by case, where a
 * wrong index is a one-line diff rather than a row in the wrong card.
 */

import { describe, it, expect } from "vitest";
import {
  layoutOf,
  moduleOf,
  moveIntoModule,
  planLessonDrop,
  reorderInModule,
} from "../lib/outlineDrag";

const start = () => ({ a: ["a1", "a2"], b: ["b1", "b2"], empty: [] as string[] });

describe("layoutOf / moduleOf", () => {
  it("lists each module's lesson ids in order", () => {
    expect(layoutOf([{ id: "a", lessons: [{ id: "a1" }, { id: "a2" }] }, { id: "b", lessons: [] }]))
      .toEqual({ a: ["a1", "a2"], b: [] });
  });

  it("finds a lesson's module, and a module answers itself", () => {
    expect(moduleOf(start(), "b2")).toBe("b");
    expect(moduleOf(start(), "empty")).toBe("empty");
    expect(moduleOf(start(), "nope")).toBeUndefined();
  });
});

describe("moveIntoModule", () => {
  it("puts a lesson into an EMPTY module", () => {
    expect(moveIntoModule(start(), "b1", "empty", null, false))
      .toEqual({ a: ["a1", "a2"], b: ["b2"], empty: ["b1"] });
  });

  it("puts it in place of the row it is over, or after it", () => {
    expect(moveIntoModule(start(), "b1", "a", "a2", false).a).toEqual(["a1", "b1", "a2"]);
    expect(moveIntoModule(start(), "b1", "a", "a2", true).a).toEqual(["a1", "a2", "b1"]);
  });

  it("goes to the end when aimed at the module rather than a row", () => {
    expect(moveIntoModule(start(), "a1", "b", null, false).b).toEqual(["b1", "b2", "a1"]);
  });

  it("leaves the layout alone for an unknown lesson or module", () => {
    const s = start();
    expect(moveIntoModule(s, "zz", "a", null, false)).toBe(s);
    expect(moveIntoModule(s, "a1", "zz", null, false)).toBe(s);
  });
});

describe("reorderInModule", () => {
  it("takes the slot of the row it is over", () => {
    expect(reorderInModule(start(), "a1", "a2").a).toEqual(["a2", "a1"]);
    expect(reorderInModule({ a: ["x", "y", "z"] }, "z", "x").a).toEqual(["z", "x", "y"]);
  });

  it("never reaches across modules", () => {
    const s = start();
    expect(reorderInModule(s, "a1", "b1")).toBe(s);
  });
});

describe("planLessonDrop", () => {
  it("is a move, carrying the target module's whole new order", () => {
    const after = moveIntoModule(start(), "b1", "empty", null, false);
    expect(planLessonDrop(start(), after, "b1"))
      .toEqual({ kind: "move", lessonId: "b1", sectionId: "empty", lessonIds: ["b1"] });
  });

  it("is a plain reorder when it stayed in its module", () => {
    const after = reorderInModule(start(), "a2", "a1");
    expect(planLessonDrop(start(), after, "a2"))
      .toEqual({ kind: "reorder", sectionId: "a", lessonIds: ["a2", "a1"] });
  });

  it("is nothing when the drop changed nothing", () => {
    expect(planLessonDrop(start(), start(), "a1")).toBeNull();
  });

  it("is still a reorder when it left and came back to a new place", () => {
    const away = moveIntoModule(start(), "a1", "b", null, false);
    const back = moveIntoModule(away, "a1", "a", "a2", true);
    expect(planLessonDrop(start(), back, "a1"))
      .toEqual({ kind: "reorder", sectionId: "a", lessonIds: ["a2", "a1"] });
  });
});

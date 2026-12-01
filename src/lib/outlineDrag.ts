/**
 * The arithmetic behind dragging a lesson around the course outline.
 *
 * Kept out of the component on purpose. The builder's DndContext decides WHEN
 * something moved; these decide WHAT the outline looks like afterwards and
 * which single write makes the server agree. Both of those are the part that
 * can be wrong in a way nobody sees until a learner meets lessons in the wrong
 * module, and both are plain data, so they are tested as plain data.
 *
 * A quiz is a lesson row with a quiz on it, so everything here moves quizzes
 * too: there is no second kind of item to keep in step.
 */

/** Module id -> the ids of the lessons in it, in running order. */
export type OutlineLayout = Record<string, string[]>;

export function layoutOf(sections: ReadonlyArray<{ id: string; lessons: ReadonlyArray<{ id: string }> }>): OutlineLayout {
  const layout: OutlineLayout = {};
  for (const s of sections) layout[s.id] = s.lessons.map((l) => l.id);
  return layout;
}

/**
 * The module an id belongs to. A module id answers itself, which is what lets
 * a drop on an EMPTY module - where there is no row to be "over" - resolve to
 * that module.
 */
export function moduleOf(layout: OutlineLayout, id: string): string | undefined {
  if (id in layout) return id;
  return Object.keys(layout).find((m) => layout[m]!.includes(id));
}

/**
 * Take a lesson out of whichever module holds it and put it in `target`.
 *
 * `overId` is the row it was dropped on, or null for the module itself (an
 * empty module, or its header). `after` puts it below that row rather than in
 * its place. With no row, it goes to the end: dropping on a module means "into
 * this one", and the end is the one place that does not reorder anything the
 * author did not touch.
 */
export function moveIntoModule(
  layout: OutlineLayout,
  lessonId: string,
  target: string,
  overId: string | null,
  after: boolean,
): OutlineLayout {
  const from = moduleOf(layout, lessonId);
  if (!from || !(target in layout)) return layout;
  const next: OutlineLayout = { ...layout, [from]: layout[from]!.filter((id) => id !== lessonId) };
  const into = next[target]!.slice();
  const at = overId === null ? -1 : into.indexOf(overId);
  into.splice(at < 0 ? into.length : at + (after ? 1 : 0), 0, lessonId);
  next[target] = into;
  return next;
}

/** Put a lesson where another one in the SAME module is. */
export function reorderInModule(layout: OutlineLayout, lessonId: string, overId: string): OutlineLayout {
  const m = moduleOf(layout, lessonId);
  if (!m || m !== moduleOf(layout, overId) || lessonId === overId) return layout;
  const ids = layout[m]!;
  const next = ids.slice();
  next.splice(ids.indexOf(lessonId), 1);
  next.splice(ids.indexOf(overId), 0, lessonId);
  return { ...layout, [m]: next };
}

export type LessonDropWrite =
  | { kind: "reorder"; sectionId: string; lessonIds: string[] }
  | { kind: "move"; lessonId: string; sectionId: string; lessonIds: string[] };

/**
 * The one write that turns `before` into `after` for this lesson, or null
 * when the drop changed nothing.
 *
 * Staying in its module is a plain reorder, the same call the chevrons make,
 * so the two gestures cannot disagree about what an in-module move is. Leaving
 * it is a move, which carries the TARGET module's whole new order: the server
 * renumbers the module it left on its own, in the same transaction.
 */
export function planLessonDrop(before: OutlineLayout, after: OutlineLayout, lessonId: string): LessonDropWrite | null {
  const from = moduleOf(before, lessonId);
  const to = moduleOf(after, lessonId);
  if (!from || !to) return null;
  const lessonIds = after[to]!;
  if (from === to) {
    const was = before[from]!;
    if (was.length === lessonIds.length && was.every((id, i) => id === lessonIds[i])) return null;
    return { kind: "reorder", sectionId: to, lessonIds };
  }
  return { kind: "move", lessonId, sectionId: to, lessonIds };
}

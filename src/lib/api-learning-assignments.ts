import { apiClient } from "./api";

/**
 * Assignments (T-520): homework on a lesson.
 *
 * A lesson with an assignment IS an assignment lesson, the way a lesson with a
 * quiz is a quiz. Its instructions are the lesson's own description; the
 * assignment adds an optional workbook link (a Google Doc to copy) and how the
 * learner finishes it:
 *
 *   SUBMIT     they send a link or a file, which completes the lesson and
 *              shows up in the course's Submissions tab;
 *   MARK_DONE  nothing to send, they mark the lesson done as with a video.
 *
 * A lesson is a quiz or an assignment, never both: the server refuses the
 * second kind.
 */

export type AssignmentMode = "SUBMIT" | "MARK_DONE";

/** What a learner sent. The stored file is only reachable through `getSubmissionFileUrl`. */
export interface AssignmentSubmission {
  id: string;
  linkUrl: string | null;
  file: { name: string; size: number; mimeType: string } | null;
  submittedAt: string;
}

/** An assignment as its author edits it. */
export interface Assignment {
  id: string;
  lessonId: string;
  workbookUrl: string | null;
  workbookTitle: string | null;
  mode: AssignmentMode;
}

export interface AssignmentDraft {
  workbookUrl?: string | null;
  workbookTitle?: string | null;
  mode?: AssignmentMode;
}

/* ── Authoring ───────────────────────────────────────────────────────────── */

export function createAssignment(lessonId: string, draft: AssignmentDraft = {}) {
  return apiClient<Assignment>(`/api/courses/lessons/${encodeURIComponent(lessonId)}/assignment`, {
    method: "POST",
    body: JSON.stringify(draft),
  });
}

export function updateAssignment(assignmentId: string, patch: AssignmentDraft) {
  return apiClient<Assignment>(`/api/courses/assignments/${encodeURIComponent(assignmentId)}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

/** The lesson stays and stops being an assignment. Its submissions go with it. */
export function deleteAssignment(assignmentId: string) {
  return apiClient<void>(`/api/courses/assignments/${encodeURIComponent(assignmentId)}`, { method: "DELETE" });
}

/* ── Handing in ──────────────────────────────────────────────────────────── */

/**
 * The server refuses files over 4 MB: the app reaches the API through a
 * Vercel route that rejects bodies over 4.5 MB before the server sees them.
 * Checked here too, so the learner hears it before uploading anything.
 */
export const MAX_SUBMISSION_BYTES = 4 * 1024 * 1024;

/** What the file picker offers. The server holds the authoritative list. */
export const SUBMISSION_ACCEPT =
  ".pdf,.doc,.docx,.odt,.ppt,.pptx,.xls,.xlsx,.txt,.jpg,.jpeg,.png,.webp,.heic";

export function submitAssignmentLink(assignmentId: string, linkUrl: string) {
  return apiClient<AssignmentSubmission>(
    `/api/courses/assignments/${encodeURIComponent(assignmentId)}/submission`,
    { method: "PUT", body: JSON.stringify({ linkUrl }) },
  );
}

/**
 * multipart, so it does not go through `apiClient` (which sets a JSON
 * content-type). Same-origin with credentials, like lesson uploads.
 */
export async function submitAssignmentFile(assignmentId: string, file: File): Promise<AssignmentSubmission> {
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch(`/api/courses/assignments/${encodeURIComponent(assignmentId)}/submission`, {
    method: "PUT",
    body: fd,
    credentials: "same-origin",
  });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.error) message = body.error;
    } catch {
      // No JSON body: the status line is all there is to report.
    }
    throw new Error(message);
  }
  return (await res.json()) as AssignmentSubmission;
}

/** A 5-minute signed link to a submitted file, for its sender or the course team. */
export function getSubmissionFileUrl(submissionId: string) {
  return apiClient<{ url: string; name: string }>(
    `/api/courses/assignment-submissions/${encodeURIComponent(submissionId)}/file`,
  );
}

/* ── The course's Submissions tab ────────────────────────────────────────── */

export interface SubmissionWithLearner extends AssignmentSubmission {
  learner: { id: string; name: string | null; usertag: string | null; profileImage: string | null };
}

export interface CourseAssignmentSubmissions {
  assignments: {
    id: string;
    lessonId: string;
    lessonTitle: string;
    sectionTitle: string;
    mode: AssignmentMode;
    submissions: SubmissionWithLearner[];
  }[];
}

export function getCourseSubmissions(productId: string) {
  return apiClient<CourseAssignmentSubmissions>(
    `/api/courses/${encodeURIComponent(productId)}/assignment-submissions`,
  );
}

/* ── Workbook helpers ────────────────────────────────────────────────────── */

/**
 * "Make a copy" for a Google Docs, Sheets or Slides link: Google's own /copy
 * URL, which asks the learner where to save their copy. Null for any other
 * link, which only gets "Open".
 */
export function googleCopyUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/^https:\/\/docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([A-Za-z0-9_-]{10,})/);
  if (!m) return null;
  return `https://docs.google.com/${m[1]}/d/${m[2]}/copy`;
}

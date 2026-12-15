"use client";

import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, Copy, ExternalLink, FileText, Link2, Loader2, Upload, X } from "lucide-react";
import type { CourseLessonAssignment } from "../lib/api-learning";
import {
  MAX_SUBMISSION_BYTES,
  SUBMISSION_ACCEPT,
  getSubmissionFileUrl,
  googleCopyUrl,
  submitAssignmentFile,
  submitAssignmentLink,
  type AssignmentSubmission,
} from "../lib/api-learning-assignments";

/**
 * An assignment as the learner meets it in the course player (T-520).
 *
 * The lesson's title and instructions are drawn by the player above this, as
 * for a quiz. This draws what an assignment adds:
 *
 *   1. the workbook, with "Make a copy" for a Google Docs, Sheets or Slides
 *      link (Google's own /copy page) and "Open" for any link;
 *   2. in SUBMIT mode, a link or a file to send, or what was sent and a way to
 *      replace it. Sending completes the lesson server-side, so `onSubmitted`
 *      is where the player re-reads progress.
 *
 * In MARK_DONE mode there is nothing to send: the player's own mark-complete
 * control finishes the lesson, exactly as for a video lesson.
 *
 * Questions about the assignment go in the lesson's comments under the player,
 * so there is deliberately no note field on the submission.
 */
export function AssignmentPlayer({
  assignment,
  onSubmitted,
}: {
  assignment: CourseLessonAssignment;
  onSubmitted?: (submission: AssignmentSubmission) => void;
}) {
  /*
   * False on a free preview the viewer has not got the course for: they can
   * read the instructions and open the workbook, but sending work needs the
   * course (the server refuses it otherwise), so the form gives way to a line
   * saying so instead of failing on Submit. Absent (an older core) means try.
   */
  const canSubmit = assignment.canSubmit ?? true;
  const t = useTranslations("learning.assignment");
  const locale = useLocale();
  const [submission, setSubmission] = useState(assignment.submission);
  const [replacing, setReplacing] = useState(false);
  const [link, setLink] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const copyUrl = googleCopyUrl(assignment.workbookUrl);
  const showForm = canSubmit && assignment.mode === "SUBMIT" && (!submission || replacing);
  const canSend = !!file || link.trim() !== "";

  const pickFile = (f: File | undefined) => {
    setError(null);
    if (!f) return;
    if (f.size > MAX_SUBMISSION_BYTES) {
      setError(t("fileTooLarge"));
      return;
    }
    setFile(f);
    setLink("");
  };

  const send = async () => {
    if (!canSend || sending) return;
    setSending(true);
    setError(null);
    try {
      const sent = file
        ? await submitAssignmentFile(assignment.id, file)
        : await submitAssignmentLink(assignment.id, link.trim());
      setSubmission(sent);
      setReplacing(false);
      setFile(null);
      setLink("");
      onSubmitted?.(sent);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t("sendFailed"));
    } finally {
      setSending(false);
    }
  };

  const openSentFile = async () => {
    if (!submission) return;
    try {
      const { url } = await getSubmissionFileUrl(submission.id);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch {
      setError(t("openFailed"));
    }
  };

  const primary = {
    background: "var(--primary-btn-bg, var(--brand-color))",
    color: "var(--primary-btn-text, var(--brand-contrast, #fff))",
    borderRadius: "var(--button-radius, 8px)",
  };
  const card = {
    borderColor: "var(--card-border, rgba(128,128,128,0.2))",
    borderRadius: "var(--card-radius, 12px)",
  };
  const eyebrow = "m-0 text-[12px] font-semibold uppercase tracking-wide opacity-60";

  return (
    <div className="flex flex-col gap-6" data-testid="assignment-player">
      {submission && !replacing && assignment.mode === "SUBMIT" && (
        <div
          className="flex items-start gap-3 px-4 py-3.5"
          style={{ background: "var(--card-bg, rgba(128,128,128,0.06))", borderRadius: "var(--card-radius, 12px)" }}
          role="status"
        >
          <Check size={20} strokeWidth={2.4} className="mt-0.5 shrink-0" style={{ color: "var(--brand-color)" }} aria-hidden="true" />
          <div className="min-w-0">
            <p className="m-0 text-[15px] font-bold">{t("submittedTitle")}</p>
            <p className="m-0 mt-0.5 text-[13px] opacity-70">
              {t("submittedOn", {
                date: new Date(submission.submittedAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }),
              })}
            </p>
          </div>
        </div>
      )}

      {(assignment.workbookUrl || assignment.hasWorkbook) && (
        <section className="flex flex-col gap-2.5">
          <h3 className={eyebrow}>{t("yourWorkbook")}</h3>
          <div className="flex flex-wrap items-center gap-3 border border-solid p-4" style={card}>
            <span
              className="grid h-11 w-11 shrink-0 place-items-center rounded-lg"
              style={{ background: "var(--card-bg, rgba(128,128,128,0.08))" }}
              aria-hidden="true"
            >
              <FileText size={20} />
            </span>
            <div className="min-w-0 flex-[1_1_200px]">
              <p className="m-0 truncate text-[15px] font-semibold">{assignment.workbookTitle || t("workbookFallback")}</p>
              {copyUrl && <p className="m-0 mt-0.5 text-[13px] opacity-60">{t("copyHint")}</p>}
            </div>
            {assignment.workbookUrl && (
              <div className="flex flex-wrap items-center gap-2">
                {copyUrl && (
                  <a
                    href={copyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-2 px-4 text-sm font-semibold no-underline"
                    style={primary}
                  >
                    <Copy size={15} aria-hidden="true" />
                    {t("makeCopy")}
                  </a>
                )}
                <a
                  href={assignment.workbookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1.5 px-3 text-sm font-semibold"
                  style={copyUrl ? { color: "var(--brand-color)" } : primary}
                >
                  {t("open")}
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
              </div>
            )}
          </div>
        </section>
      )}

      {assignment.mode === "SUBMIT" && submission && !replacing && (
        <section className="flex flex-col gap-2.5">
          <h3 className={eyebrow}>{t("whatYouSent")}</h3>
          <div className="flex items-center gap-3 border border-solid px-4 py-3" style={card}>
            {submission.file ? <FileText size={18} className="shrink-0 opacity-60" aria-hidden="true" />
              : <Link2 size={18} className="shrink-0 opacity-60" aria-hidden="true" />}
            {submission.file ? (
              <button
                type="button"
                onClick={() => void openSentFile()}
                className="min-h-11 min-w-0 flex-1 truncate border-none bg-transparent p-0 text-left text-sm font-medium underline cursor-pointer"
                style={{ color: "var(--brand-color)" }}
              >
                {submission.file.name}
              </button>
            ) : (
              <a
                href={submission.linkUrl ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 min-w-0 flex-1 items-center truncate text-sm font-medium"
                style={{ color: "var(--brand-color)" }}
              >
                <span className="truncate">{submission.linkUrl}</span>
              </a>
            )}
          </div>
          <button
            type="button"
            onClick={() => { setReplacing(true); setError(null); }}
            className="inline-flex min-h-11 items-center justify-center self-start border border-solid bg-transparent px-4 text-sm font-semibold cursor-pointer"
            style={{ ...card, borderRadius: "var(--button-radius, 8px)", color: "var(--text-color)" }}
          >
            {t("replace")}
          </button>
        </section>
      )}

      {showForm && (
        <section className="flex flex-col gap-2.5">
          <h3 className={eyebrow}>{t("sendTitle")}</h3>
          <div className="flex flex-col gap-3.5 border border-solid p-4 sm:p-5" style={card}>
            <label htmlFor={`assignment-link-${assignment.id}`} className="text-sm font-semibold">
              {t("linkLabel")}
            </label>
            <input
              id={`assignment-link-${assignment.id}`}
              type="url"
              inputMode="url"
              value={link}
              disabled={sending || !!file}
              placeholder={t("linkPlaceholder")}
              onChange={(e) => { setLink(e.target.value); setError(null); }}
              className="h-11 w-full border border-solid bg-transparent px-3.5 text-[15px] disabled:opacity-50"
              style={{ ...card, borderRadius: "var(--button-radius, 8px)", color: "var(--text-color)" }}
            />
            <div className="flex items-center gap-3 text-[13px] opacity-60" aria-hidden="true">
              <span className="h-px flex-1" style={{ background: "currentColor", opacity: 0.3 }} />
              {t("or")}
              <span className="h-px flex-1" style={{ background: "currentColor", opacity: 0.3 }} />
            </div>
            <input
              ref={fileRef}
              type="file"
              accept={SUBMISSION_ACCEPT}
              className="hidden"
              onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }}
            />
            {file ? (
              <div className="flex min-h-11 items-center gap-3 border border-solid px-3.5" style={{ ...card, borderRadius: "var(--button-radius, 8px)" }}>
                <FileText size={18} className="shrink-0 opacity-60" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{file.name}</span>
                <button
                  type="button"
                  onClick={() => setFile(null)}
                  aria-label={t("removeFile")}
                  className="grid h-11 w-11 shrink-0 place-items-center border-none bg-transparent cursor-pointer"
                  style={{ color: "var(--text-color)" }}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={sending || link.trim() !== ""}
                className="flex min-h-14 items-center justify-center gap-2 border-[1.5px] border-dashed bg-transparent text-sm cursor-pointer disabled:opacity-50"
                style={{ ...card, borderRadius: "var(--button-radius, 8px)", color: "var(--text-color)" }}
              >
                <Upload size={17} aria-hidden="true" />
                {t("uploadFile")}
              </button>
            )}
            {error && <p className="m-0 text-[13px] font-medium" style={{ color: "#b42318" }} role="alert">{error}</p>}
            <div className="mt-1 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void send()}
                disabled={!canSend || sending}
                className="inline-flex min-h-11 items-center gap-2 border-none px-5 text-[15px] font-semibold cursor-pointer disabled:cursor-default disabled:opacity-50"
                style={primary}
              >
                {sending && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
                {t("submit")}
              </button>
              {submission && replacing ? (
                <button
                  type="button"
                  onClick={() => { setReplacing(false); setFile(null); setLink(""); setError(null); }}
                  className="inline-flex min-h-11 items-center border-none bg-transparent px-3 text-sm font-semibold cursor-pointer"
                  style={{ color: "var(--text-color)" }}
                >
                  {t("cancelReplace")}
                </button>
              ) : (
                <span className="text-[13px] opacity-60">{t("submitHint")}</span>
              )}
            </div>
          </div>
        </section>
      )}

      {!canSubmit && assignment.mode === "SUBMIT" && (
        <p className="m-0 text-sm opacity-70" data-testid="assignment-preview-note">{t("previewNote")}</p>
      )}

      {/* An error that happened outside the form (opening a sent file). */}
      {error && !showForm && <p className="m-0 text-[13px] font-medium" style={{ color: "#b42318" }} role="alert">{error}</p>}
    </div>
  );
}

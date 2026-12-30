"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRight, Check, Copy, ExternalLink, FileText, Link2, Loader2, Paperclip, X } from "lucide-react";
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
 * An assignment as the learner meets it in the course player (T-520, v2).
 *
 * The lesson's title, the host line and the full instructions are drawn by the
 * player above this. This draws the work itself as numbered steps:
 *
 *   1. the workbook: a card with the app's logo, "Make a copy" for a Google
 *      Docs, Sheets or Slides share link (Google's own /copy page) and "Open"
 *      for any link;
 *   2. in SUBMIT mode, "Send your work to <host>": one field for a link, with a
 *      paperclip to attach a file instead, and one primary button. Once sent,
 *      the step becomes a "Sent to <host>" card with what was sent and a way to
 *      replace it. Sending completes the lesson server-side, so `onSubmitted`
 *      is where the player re-reads progress.
 *
 * In MARK_DONE mode there is nothing to send: the player's own mark-complete
 * control finishes the lesson, exactly as for a video lesson.
 *
 * Questions go in the lesson's comments under the player, so there is
 * deliberately no note field on the submission.
 */
export function AssignmentPlayer({
  assignment,
  hostName,
  onSubmitted,
}: {
  assignment: CourseLessonAssignment;
  /**
   * Who reads what is sent (the course owner's name), so the steps can say
   * "Send your work to Mare". Absent, the wording falls back to "Send your work".
   */
  hostName?: string | null;
  onSubmitted?: (submission: AssignmentSubmission) => void;
}) {
  /*
   * False on a free preview the viewer has not got the course for: they can
   * read the instructions and open the workbook, but sending work needs the
   * course (the server refuses it otherwise), so the form gives way to a line
   * saying so instead of failing on Send. Absent (an older core) means try.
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

  const host = hostName?.trim() || null;
  const copyUrl = googleCopyUrl(assignment.workbookUrl);
  const app = googleApp(assignment.workbookUrl);
  const hasWorkbook = !!(assignment.workbookUrl || assignment.hasWorkbook);
  const isSubmit = assignment.mode === "SUBMIT";
  const sent = isSubmit && !!submission && !replacing;
  const showForm = canSubmit && isSubmit && !sent;
  const canSend = !!file || link.trim() !== "";
  // Number the steps only when there is more than one.
  const numbered = hasWorkbook && isSubmit;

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
      const result = file
        ? await submitAssignmentFile(assignment.id, file)
        : await submitAssignmentLink(assignment.id, link.trim());
      setSubmission(result);
      setReplacing(false);
      setFile(null);
      setLink("");
      onSubmitted?.(result);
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

  const primary: CSSProperties = {
    background: "var(--primary-btn-bg, var(--brand-color))",
    color: "var(--primary-btn-text, var(--brand-contrast, #fff))",
    borderRadius: "var(--button-radius, 999px)",
  };
  const card: CSSProperties = {
    background: "var(--card-bg, transparent)",
    borderColor: "var(--card-border, rgba(128,128,128,0.2))",
    borderRadius: "var(--card-radius, 14px)",
  };
  const field: CSSProperties = {
    borderColor: "var(--card-border, rgba(128,128,128,0.28))",
    borderRadius: "var(--button-radius, 10px)",
    background: "var(--input-bg, var(--card-bg, transparent))",
  };
  const muted = "opacity-65";

  const workbookStep = hasWorkbook && (
    <Step n={1} numbered={numbered} last={!isSubmit} title={copyUrl ? t("stepCopy") : t("stepOpen")}>
      <div className="flex flex-wrap items-center gap-3.5 border border-solid p-4" style={card}>
        <span className="grid h-12 w-12 shrink-0 place-items-center" aria-hidden="true">
          {app ? <GoogleAppIcon app={app} /> : <FileText size={26} className="opacity-60" />}
        </span>
        <div className="min-w-0 flex-[1_1_180px]">
          <p className="m-0 truncate text-[15px] font-semibold">{assignment.workbookTitle || t("workbookFallback")}</p>
          <p className={`m-0 mt-0.5 text-[13px] ${muted}`}>
            {app ? GOOGLE_APP_NAME[app] : t("workbookFallback")}
            {copyUrl ? ` · ${t("copyHint")}` : ""}
          </p>
        </div>
        {assignment.workbookUrl && (
          <div className="flex flex-wrap items-center gap-1.5">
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
              className="inline-flex min-h-11 items-center gap-1.5 px-3.5 text-sm font-semibold no-underline"
              style={copyUrl ? { color: "var(--text-color)" } : primary}
            >
              {t("open")}
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          </div>
        )}
      </div>
    </Step>
  );

  const sentCard = sent && submission && (
    <div className="flex flex-col items-center gap-4 border border-solid px-5 py-7 text-center" style={card} role="status">
      <span
        className="grid h-16 w-16 place-items-center rounded-full"
        style={{ background: "var(--brand-color)", color: "var(--brand-contrast, #fff)" }}
        aria-hidden="true"
      >
        <Check size={30} strokeWidth={2.6} />
      </span>
      <div>
        <p className="m-0 text-[19px] font-bold">{host ? t("sentTo", { name: host }) : t("submittedTitle")}</p>
        <p className={`m-0 mt-1 text-[13px] ${muted}`}>
          {t("sentMeta", {
            date: new Date(submission.submittedAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }),
          })}
        </p>
      </div>
      <div className="flex w-full items-center gap-3 border border-solid px-3.5 py-2 text-left" style={field}>
        <span className="grid h-9 w-9 shrink-0 place-items-center" aria-hidden="true">
          {submission.file ? <FileText size={20} className="opacity-60" />
            : googleApp(submission.linkUrl) ? <GoogleAppIcon app={googleApp(submission.linkUrl)!} size={22} />
            : <Link2 size={20} className="opacity-60" />}
        </span>
        {submission.file ? (
          <button
            type="button"
            onClick={() => void openSentFile()}
            className="min-h-11 min-w-0 flex-1 cursor-pointer truncate border-none bg-transparent p-0 text-left text-sm font-semibold"
            style={{ color: "var(--text-color)" }}
          >
            {submission.file.name}
          </button>
        ) : (
          <a
            href={submission.linkUrl ?? undefined}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-sm font-semibold no-underline"
            style={{ color: "var(--text-color)" }}
          >
            <span className="min-w-0 flex-1 truncate">{submission.linkUrl}</span>
            <ExternalLink size={14} className="shrink-0 opacity-60" aria-hidden="true" />
          </a>
        )}
      </div>
      {canSubmit && (
        <button
          type="button"
          onClick={() => { setReplacing(true); setError(null); }}
          className="inline-flex min-h-11 cursor-pointer items-center border-none bg-transparent px-3 text-sm font-semibold underline underline-offset-4"
          style={{ color: "var(--text-color)" }}
        >
          {t("replace")}
        </button>
      )}
    </div>
  );

  const form = showForm && (
    <div className="flex flex-col gap-3">
      <label htmlFor={`assignment-link-${assignment.id}`} className="text-sm font-semibold">
        {copyUrl ? t("linkLabelCopy") : t("linkLabel")}
      </label>
      <input
        ref={fileRef}
        type="file"
        accept={SUBMISSION_ACCEPT}
        className="hidden"
        onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }}
      />
      <div className="flex min-h-12 items-center gap-2 border border-solid pl-3.5 pr-1" style={field}>
        {file ? (
          <>
            <FileText size={18} className="shrink-0 opacity-60" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-[15px] font-medium" data-testid="assignment-file-chip">{file.name}</span>
            <button
              type="button"
              onClick={() => setFile(null)}
              aria-label={t("removeFile")}
              className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center border-none bg-transparent"
              style={{ color: "var(--text-color)" }}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </>
        ) : (
          <>
            {app ? <GoogleAppIcon app={app} size={18} /> : <Link2 size={18} className="shrink-0 opacity-60" aria-hidden="true" />}
            <input
              id={`assignment-link-${assignment.id}`}
              type="url"
              inputMode="url"
              value={link}
              disabled={sending}
              placeholder={t("linkPlaceholder")}
              onChange={(e) => { setLink(e.target.value); setError(null); }}
              className="h-11 min-w-0 flex-1 border-none bg-transparent text-[15px] outline-none disabled:opacity-50"
              style={{ color: "var(--text-color)" }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={sending}
              aria-label={t("attachFile")}
              title={t("attachFile")}
              className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center border-none bg-transparent disabled:opacity-50"
              style={{ color: "var(--text-color)" }}
            >
              <Paperclip size={18} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
      <p className={`m-0 text-[13px] ${muted}`}>{t("sendHint")}</p>
      {error && <p className="m-0 text-[13px] font-medium" style={{ color: "var(--mg-danger,#b42318)" }} role="alert">{error}</p>}
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          onClick={() => void send()}
          disabled={!canSend || sending}
          className="inline-flex min-h-12 cursor-pointer items-center gap-2 border-none px-6 text-[15px] font-semibold disabled:cursor-default disabled:opacity-45"
          style={primary}
        >
          {sending && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}
          {host ? t("sendTo", { name: host }) : t("submit")}
          {!sending && <ArrowRight size={16} aria-hidden="true" />}
        </button>
        {submission && replacing ? (
          <button
            type="button"
            onClick={() => { setReplacing(false); setFile(null); setLink(""); setError(null); }}
            className="inline-flex min-h-11 cursor-pointer items-center border-none bg-transparent px-2 text-sm font-semibold"
            style={{ color: "var(--text-color)" }}
          >
            {t("cancelReplace")}
          </button>
        ) : (
          <span className={`text-[13px] ${muted}`}>{t("submitHint")}</span>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col gap-6" data-testid="assignment-player">
      {sent ? (
        <>
          {sentCard}
          {error && <p className="m-0 text-[13px] font-medium" style={{ color: "var(--mg-danger,#b42318)" }} role="alert">{error}</p>}
        </>
      ) : (
        <ol className="m-0 flex list-none flex-col p-0">
          {workbookStep}
          {isSubmit && (
            <Step n={hasWorkbook ? 2 : 1} numbered={numbered} last title={host ? t("stepSendTo", { name: host }) : t("sendTitle")}>
              {canSubmit ? form : (
                <p className={`m-0 text-sm ${muted}`} data-testid="assignment-preview-note">{t("previewNote")}</p>
              )}
            </Step>
          )}
        </ol>
      )}
    </div>
  );
}

/** One numbered step: a filled number circle, a line down to the next step, a title and its body. */
function Step({ n, numbered, last, title, children }: {
  n: number; numbered: boolean; last?: boolean; title: string; children: ReactNode;
}) {
  if (!numbered) {
    return (
      <li className="flex flex-col gap-3">
        <h3 className="m-0 text-[17px] font-bold">{title}</h3>
        {children}
      </li>
    );
  }
  return (
    <li className="relative flex gap-4">
      <div className="flex shrink-0 flex-col items-center" aria-hidden="true">
        <span
          className="grid h-8 w-8 place-items-center rounded-full text-[14px] font-bold"
          style={{ background: "var(--primary-btn-bg, var(--brand-color))", color: "var(--primary-btn-text, var(--brand-contrast, #fff))" }}
        >
          {n}
        </span>
        {!last && <span className="mt-1.5 w-px flex-1" style={{ background: "var(--card-border, rgba(128,128,128,0.3))" }} />}
      </div>
      <div className={`flex min-w-0 flex-1 flex-col gap-3 ${last ? "" : "pb-8"}`}>
        <h3 className="m-0 pt-1 text-[17px] font-bold">{title}</h3>
        {children}
      </div>
    </li>
  );
}

type GoogleApp = "document" | "spreadsheets" | "presentation";

// Product names, the same in every language.
const GOOGLE_APP_NAME: Record<GoogleApp, string> = {
  document: "Google Docs",
  spreadsheets: "Google Sheets",
  presentation: "Google Slides",
};

/** Which Google editor a link opens, for its logo. Published (/d/e/…/pub) links count too. */
function googleApp(url: string | null | undefined): GoogleApp | null {
  const m = url?.match(/^https:\/\/docs\.google\.com\/(document|spreadsheets|presentation)\//);
  return (m?.[1] as GoogleApp | undefined) ?? null;
}

/** The Google Docs / Sheets / Slides page mark: a coloured page with a folded corner and its glyph. */
function GoogleAppIcon({ app, size = 34 }: { app: GoogleApp; size?: number }) {
  const [page, fold] = app === "document" ? ["#4285F4", "#A1C2FA"] : app === "spreadsheets" ? ["#0F9D58", "#87CEAC"] : ["#F4B400", "#FADA80"];
  return (
    <svg width={size * 0.75} height={size} viewBox="0 0 36 48" aria-hidden="true" className="shrink-0">
      <path d="M3 0h21l12 12v33a3 3 0 0 1-3 3H3a3 3 0 0 1-3-3V3a3 3 0 0 1 3-3z" fill={page} />
      <path d="M24 0l12 12H27a3 3 0 0 1-3-3V0z" fill={fold} />
      {app === "document" && (
        <g fill="#fff"><rect x="8" y="22" width="20" height="2.6" rx="1" /><rect x="8" y="28" width="20" height="2.6" rx="1" /><rect x="8" y="34" width="14" height="2.6" rx="1" /></g>
      )}
      {app === "spreadsheets" && (
        <path d="M8 21h20v17H8zM10.5 23.5v3.2h6.2v-3.2zm8.8 0v3.2h6.2v-3.2zm-8.8 5.7v3.2h6.2v-3.2zm8.8 0v3.2h6.2v-3.2zm-8.8 5.7v.6h6.2v-.6zm8.8 0v.6h6.2v-.6z" fill="#fff" fillRule="evenodd" />
      )}
      {app === "presentation" && (
        <path d="M8 22h20v15H8zm2.6 2.6v9.8h14.8v-9.8z" fill="#fff" fillRule="evenodd" />
      )}
    </svg>
  );
}

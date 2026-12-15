"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ClipboardList, FileText, Link2, Loader2 } from "lucide-react";
import {
  getCourseSubmissions,
  getSubmissionFileUrl,
  type CourseAssignmentSubmissions,
  type SubmissionWithLearner,
} from "../lib/api-learning-assignments";

/**
 * The course's Submissions tab (T-520): what learners sent for each
 * assignment, in syllabus order, newest first inside each one.
 *
 * Read-only on purpose. Replying to a learner happens where the conversation
 * already is (the lesson's comments, or a message); a grade or a comment box
 * here would be a second channel nobody asked for.
 *
 * Every submission is listed, never paged: a course's homework is read top to
 * bottom, and the list is as long as the class.
 */
export function CourseSubmissions({ productId }: { productId: string }) {
  const t = useTranslations("learning.assignment");
  const locale = useLocale();
  const [data, setData] = useState<CourseAssignmentSubmissions | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await getCourseSubmissions(productId));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t("loadFailed"));
    }
  }, [productId, t]);

  useEffect(() => { void load(); }, [load]);

  if (error) {
    return (
      <div className="flex flex-col items-start gap-3 py-6" role="alert">
        <p className="m-0 text-sm">{error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="min-h-11 rounded-[var(--button-radius,8px)] border-none px-4 text-sm font-semibold cursor-pointer"
          style={{ background: "var(--muted-btn-bg, rgba(128,128,128,0.1))", color: "var(--text-color)" }}
        >
          {t("retry")}
        </button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex items-center gap-2 py-6 text-sm opacity-60">
        <Loader2 size={16} className="animate-spin" aria-hidden="true" />
        {t("loading")}
      </div>
    );
  }
  if (data.assignments.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-12 text-center" data-testid="submissions-empty">
        <ClipboardList size={28} className="opacity-40" aria-hidden="true" />
        <p className="m-0 text-[15px] font-semibold">{t("emptyTitle")}</p>
        <p className="m-0 max-w-[40ch] text-sm opacity-60">{t("emptyBody")}</p>
      </div>
    );
  }

  const when = (iso: string) =>
    new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="flex flex-col gap-8" data-testid="course-submissions">
      {data.assignments.map((a) => (
        <section key={a.id} className="flex flex-col gap-3">
          <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <div className="min-w-0">
              <p className="m-0 text-[12px] font-semibold uppercase tracking-wide opacity-55">{a.sectionTitle}</p>
              <h3 className="m-0 mt-0.5 text-[16px] font-bold leading-snug">{a.lessonTitle}</h3>
            </div>
            <span className="text-[13px] tabular-nums opacity-60">
              {a.mode === "MARK_DONE" ? t("nothingToSend") : t("sentCount", { count: a.submissions.length })}
            </span>
          </header>
          {a.mode === "SUBMIT" && a.submissions.length === 0 && (
            <p className="m-0 text-sm opacity-60">{t("noneYet")}</p>
          )}
          {a.submissions.length > 0 && (
            <ul
              className="m-0 flex list-none flex-col divide-y p-0 border border-solid"
              style={{ borderColor: "var(--card-border, rgba(128,128,128,0.2))", borderRadius: "var(--card-radius, 12px)" }}
            >
              {a.submissions.map((s) => (
                <SubmissionRow key={s.id} submission={s} when={when(s.submittedAt)} />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

function SubmissionRow({ submission: s, when }: { submission: SubmissionWithLearner; when: string }) {
  const t = useTranslations("learning.assignment");
  const [opening, setOpening] = useState(false);
  const name = s.learner.name || (s.learner.usertag ? `@${s.learner.usertag}` : t("learnerFallback"));

  const openFile = async () => {
    setOpening(true);
    try {
      const { url } = await getSubmissionFileUrl(s.id);
      window.open(url, "_blank", "noopener,noreferrer");
    } finally {
      setOpening(false);
    }
  };

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3" style={{ borderColor: "var(--card-border, rgba(128,128,128,0.2))" }}>
      {s.learner.profileImage ? (
        <img src={s.learner.profileImage} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
      ) : (
        <span
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[13px] font-bold"
          style={{ background: "var(--card-bg, rgba(128,128,128,0.12))" }}
          aria-hidden="true"
        >
          {name.replace(/^@/, "").charAt(0).toUpperCase()}
        </span>
      )}
      <div className="min-w-0 flex-[1_1_160px]">
        <p className="m-0 truncate text-sm font-semibold">{name}</p>
        <p className="m-0 text-[12.5px] opacity-60">{when}</p>
      </div>
      {s.file ? (
        <button
          type="button"
          onClick={() => void openFile()}
          disabled={opening}
          className="inline-flex min-h-11 max-w-full items-center gap-2 border-none bg-transparent px-2 text-sm font-semibold cursor-pointer disabled:opacity-50"
          style={{ color: "var(--brand-color)" }}
        >
          {opening ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <FileText size={15} aria-hidden="true" />}
          <span className="truncate">{s.file.name}</span>
        </button>
      ) : s.linkUrl ? (
        <a
          href={s.linkUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 max-w-full items-center gap-2 px-2 text-sm font-semibold"
          style={{ color: "var(--brand-color)" }}
        >
          <Link2 size={15} aria-hidden="true" />
          <span className="truncate">{t("openLink")}</span>
        </a>
      ) : null}
    </li>
  );
}

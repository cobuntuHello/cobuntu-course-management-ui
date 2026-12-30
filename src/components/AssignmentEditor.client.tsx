"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ChoiceCard } from "./BuilderModal.client";
import type { CourseLessonAssignment } from "../lib/api-learning";
import { updateAssignment, type AssignmentDraft, type AssignmentMode } from "../lib/api-learning-assignments";

/**
 * An assignment's own settings, inside its lesson's sheet (T-520).
 *
 * The instructions are the lesson's description, edited by the sheet's
 * existing "Description" row, so they are not repeated here. What an
 * assignment adds is the workbook (a link the learner opens or copies) and how
 * the learner finishes it.
 *
 * Every field commits on its own, like the rest of the sheet: the link and the
 * title when the field is left, the mode when a choice is pressed. There is no
 * Save button to forget.
 */
export function AssignmentPanel({
  assignment,
  busy,
  run,
  onChanged,
}: {
  assignment: CourseLessonAssignment;
  busy: boolean;
  /** The sheet's busy wrapper, so a failed write is reported like every other. */
  run: (fn: () => Promise<unknown>) => Promise<unknown> | void;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("learning.assignment");
  const [url, setUrl] = useState(assignment.workbookUrl ?? "");
  const [title, setTitle] = useState(assignment.workbookTitle ?? "");

  // A refresh after a save brings the server's version (trimmed, normalised).
  useEffect(() => setUrl(assignment.workbookUrl ?? ""), [assignment.workbookUrl]);
  useEffect(() => setTitle(assignment.workbookTitle ?? ""), [assignment.workbookTitle]);

  const save = (patch: AssignmentDraft) =>
    run(async () => {
      await updateAssignment(assignment.id, patch);
      await onChanged();
    });

  const commitUrl = () => {
    const next = url.trim();
    if (next === (assignment.workbookUrl ?? "")) return;
    void save({ workbookUrl: next || null });
  };
  const commitTitle = () => {
    const next = title.trim();
    if (next === (assignment.workbookTitle ?? "")) return;
    void save({ workbookTitle: next || null });
  };
  const pickMode = (mode: AssignmentMode) => {
    if (mode !== assignment.mode) void save({ mode });
  };

  const urlId = `assignment-workbook-url-${assignment.id}`;
  const titleId = `assignment-workbook-title-${assignment.id}`;
  const field =
    "h-11 w-full rounded-[10px] border border-solid border-[color-mix(in_srgb,var(--mg-ink,#151515)_12%,transparent)] bg-white px-3 text-[14px] focus:outline-none focus:border-[color-mix(in_srgb,var(--mg-ink,#151515)_32%,transparent)]";

  return (
    <div className="mt-3 flex flex-col gap-4" data-testid="assignment-panel">
      <div className="flex flex-col gap-2">
        <span className="text-[13.5px] font-semibold text-zinc-800">{t("workbook")}</span>
        <span className="text-[12.5px] leading-[1.45] text-zinc-500">{t("workbookHint")}</span>
        <label htmlFor={urlId} className="sr-only">{t("workbookLink")}</label>
        <input
          id={urlId}
          type="url"
          inputMode="url"
          value={url}
          placeholder={t("workbookLinkPlaceholder")}
          disabled={busy}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={commitUrl}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
          className={field}
        />
        <label htmlFor={titleId} className="sr-only">{t("workbookTitle")}</label>
        <input
          id={titleId}
          type="text"
          value={title}
          placeholder={t("workbookTitlePlaceholder")}
          disabled={busy}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
          className={field}
        />
      </div>

      <div className="flex flex-col gap-2" role="radiogroup" aria-label={t("finishLabel")}>
        <span className="text-[13.5px] font-semibold text-zinc-800">{t("finishLabel")}</span>
        <ChoiceCard
          selected={assignment.mode === "SUBMIT"}
          title={t("modeSubmit")}
          hint={t("modeSubmitHint")}
          disabled={busy}
          onSelect={() => pickMode("SUBMIT")}
        />
        <ChoiceCard
          selected={assignment.mode === "MARK_DONE"}
          title={t("modeMarkDone")}
          hint={t("modeMarkDoneHint")}
          disabled={busy}
          onSelect={() => pickMode("MARK_DONE")}
        />
      </div>
    </div>
  );
}

import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import en from "./en.json";

/**
 * One dialog holds both ways to put a video in a course.
 *
 * The builder used to show a drop zone with a quieter button under it, "Or link
 * a video you have online". That ranks the two before the author has said what
 * they have, and the author whose video is already on YouTube read the big
 * target first and the small grey line last, if at all. Both are answers to
 * "where is the video", so the card asks and the dialog holds both.
 *
 * Asserted against the source, which is what the rest of the learning suite
 * does for this component: mounting the real builder needs the config provider,
 * the upload client and four fetches standing up.
 */

const root = join(__dirname, "..");
const builder = readFileSync(join(root, "components/CourseBuilder.client.tsx"), "utf8");
const sheet = readFileSync(join(root, "components/ModalSheet.tsx"), "utf8");

describe("the two sources live in one dialog", () => {
    it("the card opens the dialog rather than the file picker", () => {
        /*
         * The whole point. A click that went straight to the file picker would
         * rule out the other source without ever naming it, which is the bug
         * the merge exists to fix.
         */
        expect(builder).toContain("onActivate={() => setOpen(true)}");
        expect(builder).toMatch(/if \(onActivate\) onActivate\(\); else inputRef\.current\?\.click\(\);/);
    });

    it("the dialog carries the upload zone AND the link field", () => {
        const modal = builder.slice(builder.indexOf("function AddVideoLessonModal"));
        expect(modal).toContain('title={t("addVideoUploadTitle")}');
        expect(modal).toContain('placeholder={t("linkVideoPlaceholder")}');
        // The rule between them, so neither reads as a footnote to the other.
        expect(modal).toContain('t("addVideoOr")');
    });

    it("dropping on the card still works without opening anything", () => {
        /*
         * A file already dragged over the page IS the answer. Making that
         * person open a dialog to say it again would be a step added for the
         * sake of symmetry.
         */
        const card = builder.slice(builder.indexOf("function AddLessonCard"));
        expect(card).toContain("onFiles={onFiles}");
    });

    it("choosing a file inside the dialog commits immediately", () => {
        // A confirm step after a file picker is a second click for a choice
        // already made. The footer's primary reads on the LINK, which can be
        // half-typed, not on the dialog as a whole.
        expect(builder).toContain("onFiles={(files) => { onFiles(files); onClose(); }}");
        expect(builder).toContain("confirmDisabled={!url.trim()}");
    });

    it("leaves no second entry point behind", () => {
        // The old standalone "Or link a video you have online" button. A
        // half-done merge would show both it and the dialog.
        expect(builder).not.toContain('t("linkVideo")');
        /*
         * Two drop zones only: the one the dialog holds and the one the card
         * is. A module footer rendering its own again would be the old
         * side-by-side layout coming back.
         */
        expect(builder.match(/<DropZone\b/g) ?? []).toHaveLength(2);
        /*
         * No LinkVideoRow at all any more. The per-lesson strip used to carry
         * one, and it became a second route to what Replace already does:
         * Replace opens this same dialog, with both halves, pointed at the
         * lesson. The component went with its only call site.
         */
        expect(builder).not.toContain("LinkVideoRow");
    });

    it("the lesson's own picker gets BOTH halves, pointed at that lesson", () => {
        /*
         * This used to assert the opposite: the per-lesson strip got the link
         * form ALONE (no `onFiles`), because the strip carried its own upload
         * button a centimetre away and two routes to one outcome is one too
         * many.
         *
         * The strip is gone. Replace opens this dialog now, so the dialog has
         * to be the whole question - a file or a link - and it has to write to
         * the LESSON rather than to the section, or it would create a new
         * lesson instead of replacing this one's video.
         */
        const picker = builder.slice(builder.indexOf("open={videoPicker}"));
        expect(picker.slice(0, 600)).toContain("onFiles=");
        expect(picker.slice(0, 600)).toContain("target={{ lessonId: lesson.id }}");
    });

    it("does not promise an upload half it is not showing", () => {
        /*
         * Found by rendering it, not by reading it. The link-only form still
         * wore "Add a video lesson" over "Upload a file, or use a video you
         * already have on YouTube", with no upload anywhere on screen. The
         * heading has to follow the content.
         */
        /*
         * The `both` ternary is still the DEFAULT, and that is what this
         * pins. A caller may now override the heading - the lesson sheet
         * does, because it is replacing a video rather than adding a lesson -
         * but an override is a deliberate act at a call site, whereas the
         * fallback is what every other caller silently gets. If the fallback
         * stopped following the content, the bug would be back everywhere.
         */
        expect(builder).toContain('title={title ?? (both ? t("addVideoTitle") : t("linkVideoLabel"))}');
        expect(builder).toContain('subtitle={both ? t("addVideoSubtitle") : t("linkVideoExplainer")}');
        expect(builder).toContain("const both = !!onFiles;");
    });

    it("every string it shows resolves", () => {
        const b = en.learning.builder as Record<string, string>;
        for (const key of [
            "addLessonCardTitle", "addLessonCardHint",
            "addVideoTitle", "addVideoSubtitle", "addVideoUploadTitle", "addVideoOr",
            "addLessonHint", "linkVideoLabel", "linkVideoPlaceholder",
            "linkVideoWarnTitle", "linkVideoWarning", "linkVideoConfirm", "linkVideoBusy",
        ]) {
            expect(b[key], key).toBeTruthy();
        }
    });
});

describe("the sheet is a sheet, not a modal wearing a handle", () => {
    it("moves, drags and closes through the shared hook", () => {
        // The drag, the slide, Escape, the page lock and reduced motion are
        // useSheet's, tested where it lives. Here: that this window uses it,
        // and that nothing closes it by going round the slide out.
        expect(sheet).toContain("useSheet({ open, onClose, busy })");
        expect(sheet).toContain("ref={panelRef}");
        expect(sheet).toContain("<ModalCloseX onClick={close}");
        expect(sheet).not.toContain("onClick={onClose}");
    });

    it("is a sheet on a phone and a modal on a desktop", () => {
        expect(sheet).toContain("items-end justify-center p-0 sm:items-center sm:p-4");
        expect(sheet).toContain("rounded-t-2xl shadow-xl sm:rounded-[var(--card-radius,16px)]");
    });

    it("keeps the muted X in the header row and the standard footer pair", () => {
        expect(sheet).toContain("<ModalCloseX");
        // In the header row beside the title, like every other window, not
        // floating over the corner.
        expect(sheet).not.toContain('className="absolute right-4 top-4"');
        // Side by side and right-aligned, never stretched across the row.
        expect(sheet).toContain('className="flex justify-end gap-2 px-6 pt-4"');
        expect(sheet).not.toContain("flex-1 cursor-pointer px-5 py-3");
    });

    it("escapes the blurred header's containing block", () => {
        // A `fixed` scrim inside a `backdrop-filter` subtree resolves against
        // that header's box, not the viewport.
        expect(sheet).toContain("createPortal(");
        expect(sheet).toContain("document.body,");
    });
});

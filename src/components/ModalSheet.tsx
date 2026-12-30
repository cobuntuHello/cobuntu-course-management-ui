"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useSheet } from "@cobuntu/management-ui-shared";
import { ModalCloseX } from "./ModalClose";
import { ModalIconWell } from "./BuilderModal.client";

/**
 * One dialog that is a modal on a desktop and a bottom sheet on a phone.
 *
 * ── Why this exists ─────────────────────────────────────────────────────────
 *
 * Every modal in this app had been rebuilding the same four things by hand:
 * the portal, the Escape key, the `items-end sm:items-center` switch that makes
 * it a sheet on a phone, and the muted close control. They drifted, which is
 * how one of them ended up with no Escape at all and another with a close
 * button only in the corner a thumb cannot reach.
 *
 * The motion (slide, drag, dismissal) is the shared `useSheet`.
 */

export function ModalSheet({
    open,
    onClose,
    title,
    subtitle,
    icon,
    label,
    children,
    footer,
    /**
     * Blocks every dismissal: Escape, the backdrop, the X and the drag. For the
     * stretch where closing would abandon something already in flight.
     */
    busy = false,
    closeLabel = "Close",
    /** `max-w-md` unless a caller needs more room. Desktop only. */
    widthClass = "sm:max-w-md",
}: {
    open: boolean;
    onClose: () => void;
    title: string;
    subtitle?: string;
    /** The header icon, in a grey well beside the title (refined look). */
    icon?: ReactNode;
    /** For the dialog's accessible name when it differs from the visible title. */
    label?: string;
    children: ReactNode;
    footer?: ReactNode;
    busy?: boolean;
    closeLabel?: string;
    widthClass?: string;
}) {
    const { mounted, panelRef, scrimRef, dismiss: close } = useSheet({ open, onClose, busy });
    if (!mounted || typeof document === "undefined") return null;

    return createPortal(
        /*
         * PORTALLED TO BODY, and not optional. The community header carries
         * `backdrop-filter: blur()`, and a blurred element becomes the
         * containing block for its `position: fixed` descendants, so a scrim
         * rendered inside that subtree resolves against the header's box rather
         * than the viewport. See ModalClose for the same note.
         */
        /*
         * ── z-[130], ABOVE BottomSheet's z-[120] ───────────────────────
         *
         * This sheet is opened from two places and one of them is from INSIDE
         * a BottomSheet: the lesson dialog's Replace, and its "Link a video".
         * At z-[60] both of those rendered behind the sheet that raised them -
         * the backdrop dimmed, the lesson dialog stayed lit on top of it, and
         * the dialog you had just asked for was invisible.
         *
         * Raised here rather than behind a `nested` flag on the caller. The
         * flag would be right at two call sites and forgotten at the third,
         * and there is no case in this package where a BottomSheet should
         * cover a ModalSheet: ModalSheet is not exported, its only consumer is
         * AddVideoLessonModal, and that is opened either from the page or from
         * a BottomSheet. Above is always the correct answer.
         *
         * The desktop header is z-[52] and BottomSheet is z-[120]; this sits
         * one layer over the highest of them.
         */
        <div
            className="fixed inset-0 z-[130] flex items-end justify-center p-0 sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={label ?? title}
        >
            <div data-window-dim="" ref={scrimRef} className="absolute inset-0 bg-black/40" onClick={close} aria-hidden="true" />

            <div data-window=""
                ref={panelRef}
                className={`relative w-full ${widthClass} max-h-[92vh] overflow-hidden rounded-t-2xl shadow-xl sm:rounded-[var(--card-radius,16px)]`}
                style={{ background: "var(--bg-color)" }}
            >
                <div>
                    {/* Decorative: the backdrop and the X both already dismiss. */}
                    <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
                        <span className="h-1 w-9 rounded-full" style={{ background: "rgba(128,128,128,0.3)" }} />
                    </div>


                    <div className="flex items-start gap-3 px-6 pb-4 pt-5">
                        {icon && <ModalIconWell>{icon}</ModalIconWell>}
                        <div className="min-w-0 flex-1 self-center">
                        <h3
                            className="m-0 text-[15px] font-semibold"
                            style={{ color: "var(--text-color)" }}
                        >
                            {title}
                        </h3>
                        {subtitle && (
                            <p className="m-0 mt-1 text-[12.5px] leading-snug" style={{ color: "var(--text-color)", opacity: 0.55 }}>
                                {subtitle}
                            </p>
                        )}
                        </div>
                        <ModalCloseX onClick={close} label={closeLabel} style={{ marginRight: -4, marginTop: -4 }} />
                    </div>
                </div>

                {/* The body scrolls on its own so a tall sheet never pushes its
                    footer off a short screen. */}
                <div className="max-h-[60vh] overflow-y-auto px-6">{children}</div>

                {footer && (
                    <div
                        className="flex justify-end gap-2 px-6 pt-4"
                        /* Clear of the home indicator when this is a sheet. */
                        style={{ paddingBottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}
                    >
                        {footer}
                    </div>
                )}
            </div>
        </div>,
        document.body,
    );
}

/** The two footer buttons every one of these dialogs ends with. */
export function SheetFooterButtons({
    onCancel,
    onConfirm,
    cancelLabel,
    confirmLabel,
    confirmDisabled = false,
    busy = false,
}: {
    onCancel: () => void;
    onConfirm: () => void;
    cancelLabel: string;
    confirmLabel: string;
    confirmDisabled?: boolean;
    busy?: boolean;
}) {
    return (
        <>
            {/* Side by side, right-aligned, primary on the right where the eye
                finishes: the same footer every window has. Not stretched to
                fill the row. */}
            <button
                type="button"
                onClick={onCancel}
                disabled={busy}
                className="inline-flex h-10 items-center justify-center cursor-pointer px-4 text-[13px] font-medium transition-colors disabled:opacity-50"
                style={{
                    background: "rgba(128,128,128,0.1)",
                    color: "var(--text-color)",
                    border: "none",
                    borderRadius: "var(--button-radius, 10px)",
                }}
            >
                {cancelLabel}
            </button>
            <button
                type="button"
                onClick={onConfirm}
                disabled={confirmDisabled || busy}
                className="inline-flex h-10 items-center justify-center cursor-pointer border-none px-5 text-[13px] font-semibold transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                style={{
                    background: "var(--primary-btn-bg, var(--brand-color))",
                    color: "var(--primary-btn-text, var(--brand-contrast, #fff))",
                    borderRadius: "var(--button-radius, 10px)",
                }}
            >
                {confirmLabel}
            </button>
        </>
    );
}

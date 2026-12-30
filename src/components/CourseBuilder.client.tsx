"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ModalSheet, SheetFooterButtons } from "./ModalSheet";
import { secondaryButtonStyle } from "./ModalClose";
import { readYoutubeDuration } from "../lib/youtube-media";
import { AlertCircle, AlignLeft, Unlock, Captions, Check, ChevronDown, ChevronRight, ChevronUp, CircleHelp, ClipboardList, Eye, FileText, FileX2, Film, Gauge, GripVertical, Loader2, Lock, Paperclip, Trash2, Upload } from "lucide-react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  MeasuringStrategy,
  closestCenter,
  getFirstCollision,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
  type Modifier,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AddCard, BuilderModal, ChoiceCard, ConfirmModal, ModalButton, ModalFooter } from "./BuilderModal.client";
/* Straight from management-ui-shared: product-management-ui's MarkdownEditor
   is only a re-export of this one (T-321), and going through it tied this
   package to whichever pmui its lockfile happened to pin (0.71.0, which
   predates the export, so tsc and the description tests failed here). */
import { MarkdownEditor, htmlToPlainText, Select } from "@cobuntu/management-ui-shared";
import type { SelectOption } from "@cobuntu/management-ui-shared";
import { markdownIsEmpty } from "../lib/markdownIsEmpty";
import { isVideoFile } from "../lib/isVideoFile";
import type { CourseLesson, CourseLessonMedia, CourseSection } from "../lib/api-learning";
import { getCourseContentClient } from "../lib/api-learning";
import { ApiError } from "../lib/api";
import {
  createLesson,
  createSection,
  deleteLesson,
  deleteLessonMedia,
  deleteSection,
  moveLesson,
  reorderLessons,
  reorderSections,
  setPreviewBoundary,
  getSyllabusVisibility,
  setSyllabusVisibility,
  updateLesson,
  updateSection,
  uploadLessonMedia,
  uploadCourseFile,
  linkLessonVideo,
  type UploadTarget,
} from "../lib/api-learning-authoring";
import { UploadCancelled, overweightVideo } from "../lib/resumable-upload";
import { lessonNameFromFile } from "../lib/lessonNameFromFile";
import {
  layoutOf,
  moduleOf,
  moveIntoModule,
  planLessonDrop,
  reorderInModule,
  type OutlineLayout,
} from "../lib/outlineDrag";
import { durationLabel } from "../lib/courseRuntime";
import { createQuiz } from "../lib/api-learning-quizzes";
import { createAssignment } from "../lib/api-learning-assignments";
import { AssignmentPanel } from "./AssignmentEditor.client";
import {
  QuestionTypePicker,
  QuizMarkingEditor,
  QuizPanel,
  QuestionEditor,
  questionKind,
  useCreateQuestion,
  useQuizAuthoring,
} from "./QuizEditor.client";
import { useBusy, WriteFailureProvider } from "../lib/useBusy";

/**
 * The course builder.
 *
 * ── Every write is followed by a re-read ───────────────────────────────────
 *
 * Nothing here patches local state from a response. The syllabus has derived
 * shape a client cannot recompute honestly — `order` values the server assigns,
 * `locked` computed per viewer, media rows the upload endpoint names — and a
 * builder that guesses at them shows the author a course that does not match
 * the one their buyers will get.
 *
 * The cost is a round trip per edit, on a page one person uses while building
 * something they will sell. That is the right side of the trade.
 *
 * ── Reordering writes the whole list ───────────────────────────────────────
 *
 * `order` is indexed and NOT unique, deliberately, so two rows may briefly hold
 * the same number without the database objecting. A "move this one to index N"
 * write would therefore leave a half-applied order behind on a failure, and
 * reads break ties on createdAt — which is not the order anybody chose. So a
 * move sends the entire id list.
 */

/**
 * The syllabus in the v2 creation wizard's look: cream page, white cards with
 * a 2px line and a 4px foot, tilted icon tiles, one accent.
 *
 * ── Why a stylesheet and not Tailwind classes ──────────────────────────────
 *
 * Two reasons, both about where this renders.
 *
 * 1. The accent is the COMMUNITY's brand (`--brand-color`, Cobuntu copper when
 *    none is set), and most of the drawing is that colour mixed toward white
 *    or black: the tile wash, the dark edge under a badge, the halo round a
 *    module a row is about to land in. Those are color-mix() expressions over
 *    a variable, which Tailwind cannot generate from a class name.
 *
 * 2. Inside the wizard, the host's v2 shell restyles bare inputs and some
 *    Tailwind shapes with !important (`.cw2-shell input:not(...)`, specificity
 *    0,5,1, and `.cw2-shell .rounded-2xl.bg-zinc-50`). A title field styled by
 *    utilities loses to that and comes out 14px on white instead of a 16px
 *    semibold heading. So the fields here repeat their class until they
 *    out-rank it (`.cb2-field` x6, 0,6,1), with !important to match, and the
 *    cards avoid the utility pairs the shell targets. Outside the wizard
 *    (the course's own content page) nothing competes and the same rules
 *    apply as written.
 *
 * Every class is prefixed `cb2-` and unscoped, so a lesson's dialog, which
 * portals out of the builder's DOM, can still use them while the builder is
 * mounted. Motion is decoration: reduced motion turns it off.
 */
const CB2_CSS = `
.cb2-card,.cb2-module,.cb2-tile{--cb2-accent:var(--brand-color,#cc8450);--cb2-edge:color-mix(in srgb,var(--cb2-accent) 78%,var(--mg-ink,#000));--cb2-deep:color-mix(in srgb,var(--cb2-accent) 70%,var(--mg-ink,#000));--cb2-tint:color-mix(in srgb,var(--cb2-accent) 14%,var(--mg-paper,#fff));--cb2-wash:color-mix(in srgb,var(--cb2-accent) 8%,var(--mg-paper,#fff));--cb2-halo:color-mix(in srgb,var(--cb2-accent) 11%,var(--mg-paper,#fff))}
.cb2-card{background:var(--mg-paper,#fff);border:1px solid color-mix(in srgb,var(--mg-ink,#151515) 8%,transparent);border-radius:14px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 1px 4px rgba(0,0,0,.03);color:var(--mg-ink,#18181b)}
.cb2-panel{border-radius:14px;padding:16px}
.cb2-module{position:relative;background:var(--mg-paper,#fff);border:1px solid color-mix(in srgb,var(--mg-ink,#151515) 8%,transparent);border-radius:14px;padding:14px;color:var(--mg-ink,#18181b);transition:border-color .15s,background-color .15s,box-shadow .15s}
.cb2-module--target{border-color:var(--cb2-accent);background:var(--cb2-wash);box-shadow:0 0 0 3px var(--cb2-halo)}
.cb2-head{display:flex;flex-wrap:wrap;align-items:center;column-gap:10px;row-gap:2px}
@media (min-width:640px){.cb2-head{flex-wrap:nowrap}}
.cb2-num{flex:none;width:30px;height:30px;border-radius:999px;background:color-mix(in srgb,var(--mg-ink,#151515) 6%,transparent);color:var(--mg-ink,#151515);font-weight:600;font-size:14px;display:flex;align-items:center;justify-content:center;font-variant-numeric:tabular-nums}
.cb2-count{flex:none;font-size:12.5px;color:color-mix(in srgb,var(--mg-ink,#151515) 44%,transparent);font-variant-numeric:tabular-nums;order:9;flex-basis:100%;padding-left:30px}
@media (min-width:640px){.cb2-count{order:0;flex-basis:auto;padding-left:0}}
.cb2-body{display:flex;flex-direction:column;gap:10px;margin-top:14px}
.cb2-sec{margin:0;font-size:12.5px;font-weight:500;color:color-mix(in srgb,var(--mg-ink,#151515) 44%,transparent)}
.cb2-grip{color:#a1a1aa}
.cb2-tile{display:flex;align-items:center;gap:14px;width:100%;box-sizing:border-box;background:var(--mg-paper,#fff);border:1px solid color-mix(in srgb,var(--mg-ink,#151515) 8%,transparent);border-radius:12px;text-align:left;color:var(--mg-ink,#18181b);transition:border-color .15s,box-shadow .15s}
button.cb2-tile{cursor:pointer;font:inherit}
button.cb2-tile:hover:not(:disabled){border-color:color-mix(in srgb,var(--mg-ink,#151515) 20%,transparent)}
.cb2-setting{min-height:52px;padding:10px 12px 10px 16px}.cb2-group{border:1px solid color-mix(in srgb,var(--mg-ink,#151515) 12%,transparent);border-radius:12px;background:var(--mg-paper,#fff);overflow:hidden}.cb2-group>.cb2-tile,.cb2-group>.cb2-card{border:0;border-radius:0;box-shadow:none;transform:none}.cb2-group>*+*{border-top:1px solid color-mix(in srgb,var(--mg-ink,#151515) 10%,transparent)!important}
.cb2-ico{display:flex;flex:none;color:color-mix(in srgb,var(--mg-ink,#151515) 64%,transparent)}
.cb2-row{min-height:60px;gap:10px;padding:8px 10px}
.cb2-row--lifted{border-color:var(--cb2-accent);box-shadow:0 1px 3px #00000005,0 2px 7px #00000008,0 3px 14px #0000000a,0 7px 29px #0000000d,0 20px 80px #0000000f;transform:scale(1.02);cursor:grabbing}
.cb2-row--lifted .cb2-grip{color:var(--cb2-accent)}
.cb2-bub{display:flex;align-items:center;justify-content:center;flex:none;width:40px;height:40px;border-radius:999px}
.cb2-bub--sm{width:34px;height:34px;border-radius:999px}
.cb2-tilt{transform:none}
.cb2-tone-accent,.cb2-tone-quiz,.cb2-tone-assignment,.cb2-tone-free,.cb2-tone-muted{background:color-mix(in srgb,var(--mg-ink,#151515) 6%,transparent);color:color-mix(in srgb,var(--mg-ink,#151515) 64%,transparent)}
.cb2-add{display:flex;align-items:center;gap:12px;width:100%;box-sizing:border-box;padding:14px;background:var(--mg-paper,#fff);border:1px dashed color-mix(in srgb,var(--mg-ink,#151515) 16%,transparent);border-radius:12px;text-align:left;color:var(--mg-ink,#18181b);transition:border-color .15s}
.cb2-add:hover{border-color:color-mix(in srgb,var(--mg-ink,#151515) 32%,transparent)}
.cb2-add[data-disabled]:hover{transform:none;border-color:color-mix(in srgb,var(--mg-ink,#151515) 16%,transparent)}
.cb2-add[data-disabled]:hover .cb2-bub{transform:none}
.cb2-drophint{min-height:60px;box-sizing:border-box;border-radius:12px;border:1.5px dashed var(--cb2-accent,var(--brand-color,#cc8450));background:color-mix(in srgb,var(--brand-color,#cc8450) 8%,var(--mg-paper,#fff));display:flex;align-items:center;justify-content:center;padding:8px 14px;font-size:13px;font-weight:600;text-align:center;color:color-mix(in srgb,var(--brand-color,#cc8450) 78%,var(--mg-ink,#000))}
.cb2-cutline{flex:1;border-top:2px dashed var(--brand-color,#cc8450)}
.cb2-cutlabel{color:color-mix(in srgb,var(--brand-color,#cc8450) 78%,var(--mg-ink,#000))}
.cb2-gbtn{display:inline-flex;align-items:center;gap:8px;height:44px;padding:0 14px;border:0;border-radius:10px;background:color-mix(in srgb,var(--mg-ink,#151515) 4%,transparent);font:inherit;font-size:14px;font-weight:500;color:var(--mg-ink2,#3f3f46);cursor:pointer;transition:background-color .15s}
.cb2-gbtn:hover:not(:disabled){background:color-mix(in srgb,var(--mg-ink,#151515) 8%,transparent)}
.cb2-gbtn:disabled{opacity:.4;cursor:default}
.cb2-gbtn--danger{color:var(--mg-danger,#b91c1c)}
.cb2-gbtn--danger:hover:not(:disabled){background:var(--mg-danger-wash,#fdecec)}
.cb2-move{display:grid;place-items:center;width:34px;height:44px;padding:0;border:0;background:transparent;color:var(--mg-ink2,#3f3f46);cursor:pointer}
.cb2-move>span{display:grid;place-items:center;width:32px;height:32px;border-radius:999px;background:color-mix(in srgb,var(--mg-ink,#151515) 6%,transparent);transition:background-color .15s}
.cb2-move:hover:not(:disabled)>span{background:color-mix(in srgb,var(--mg-ink,#151515) 10%,transparent)}
.cb2-move:disabled{color:#a1a1aa;cursor:default}
.cb2-move:disabled>span{background:transparent}
input.cb2-field.cb2-field.cb2-field.cb2-field.cb2-field.cb2-field{box-sizing:border-box;border:1px solid color-mix(in srgb,var(--mg-ink,#151515) 12%,transparent)!important;background:var(--mg-paper,#fff)!important;color:var(--mg-ink,#18181b);padding:0 12px;outline:none!important;box-shadow:none!important;transition:border-color .15s}
input.cb2-field.cb2-field.cb2-field.cb2-field.cb2-field.cb2-field:focus{border-color:var(--brand-color,#cc8450)!important}
input.cb2-field--module.cb2-field.cb2-field.cb2-field.cb2-field.cb2-field{height:44px;border-radius:10px!important;font-size:16px!important;font-weight:600}
input.cb2-field--row.cb2-field.cb2-field.cb2-field.cb2-field.cb2-field{height:40px;border-radius:10px!important;font-size:15px!important;font-weight:600}
@media (prefers-reduced-motion:reduce){.cb2-module,.cb2-tile,.cb2-add,.cb2-bub{transition:none!important}.cb2-row--lifted{transform:none}}
.cb2-lessondesc{font-size:12.5px;line-height:1.4;color:color-mix(in srgb,var(--mg-ink,#151515) 60%,transparent);padding:0 2px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
/* The clean look (T-530). The wizard puts .cw2-clean on its root and on <body>, which also turns --brand-color into ink,
   so everything below is neutral and follows the community's own text and background colours: white label. */
.cw2-clean .cb2-module{background:transparent;border:1px solid transparent;border-radius:14px;padding:0;box-shadow:none}
.cw2-clean .cb2-module--target{border-color:var(--cb2-accent);background:var(--cb2-wash);box-shadow:0 0 0 3px var(--cb2-halo);padding:14px}
.cw2-clean .cb2-num{background:var(--mg-accent,var(--text-color,#18181b));color:var(--mg-on-accent,var(--bg-color,#fff))}
.cw2-clean .cb2-tile,.cw2-clean .cb2-add,.cw2-clean .cb2-addcard{background:linear-gradient(180deg,var(--bg-color,#fff) 0%,color-mix(in srgb,var(--text-color,#18181b) 3.5%,var(--bg-color,#fff)) 100%)!important;border:1px solid color-mix(in srgb,var(--text-color,#18181b) 11%,transparent)!important;border-radius:14px!important;box-shadow:0 1px 0 color-mix(in srgb,var(--bg-color,#fff) 70%,var(--mg-paper,#fff)) inset,0 1px 2px rgba(24,24,27,.07),0 6px 14px -6px rgba(24,24,27,.14)!important;transition:box-shadow .15s ease,border-color .15s ease}
.cw2-clean button.cb2-tile:hover:not(:disabled),.cw2-clean .cb2-add:hover,.cw2-clean .cb2-addcard:hover:not(:disabled){border-color:color-mix(in srgb,var(--mg-ink,#18181b) 22%,transparent)!important;box-shadow:0 1px 0 color-mix(in srgb,var(--bg-color,#fff) 70%,var(--mg-paper,#fff)) inset,0 2px 4px rgba(24,24,27,.09),0 10px 20px -8px rgba(24,24,27,.20)!important}
.cw2-clean .cb2-row--lifted{border-color:color-mix(in srgb,var(--mg-ink,#18181b) 30%,transparent)!important}
.cw2-clean .cb2-group>.cb2-tile{box-shadow:none!important;border:0!important;border-radius:0!important;background:transparent!important}
.cw2-clean input.cb2-field.cb2-field.cb2-field.cb2-field.cb2-field.cb2-field{background-color:color-mix(in srgb,var(--text-color,#18181b) 2.5%,var(--bg-color,#fff))!important;border:1px solid color-mix(in srgb,var(--mg-ink,#18181b) 18%,transparent)!important;padding-right:38px!important;background-repeat:no-repeat!important;background-position:right 12px center!important;background-size:15px 15px!important;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2371717a' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 20h9'/%3E%3Cpath d='M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z'/%3E%3C/svg%3E")!important;box-shadow:0 1px 0 var(--mg-shine,rgba(255,255,255,.9)) inset!important}
.cw2-clean input.cb2-field.cb2-field.cb2-field.cb2-field.cb2-field.cb2-field:focus{border-color:var(--text-color,#18181b)!important;box-shadow:0 0 0 3px rgba(24,24,27,.08)!important}
.cw2-clean .cb2-add,.cw2-clean .cb2-addcard{flex-direction:column;align-items:flex-start;gap:10px;padding:14px 14px 15px;border-style:solid!important}
.cw2-clean .cb2-add .cb2-bub,.cw2-clean .cb2-addcard>span:first-child{width:30px;height:30px;border-radius:999px;background:var(--mg-fill,var(--mg-ink,linear-gradient(180deg,#3a3a40,#18181b)))!important;color:var(--mg-on-fill,var(--mg-on-ink,#fff))!important;box-shadow:0 2px 4px rgba(24,24,27,.28)}
.cw2-clean .cb2-addcard--primary{flex-direction:row!important;align-items:center!important;justify-content:center;gap:10px;min-height:54px;background:var(--mg-fill,var(--mg-ink,linear-gradient(180deg,#3a3a40,#18181b)))!important;border:0!important;color:var(--mg-on-fill,var(--mg-on-ink,#fff))!important}
.cw2-clean .cb2-addcard--primary>span:first-child{width:auto;height:auto;background:transparent!important;box-shadow:none}
.cw2-clean .cb2-addcard--primary span{color:var(--mg-on-fill,var(--mg-on-ink,#fff))!important}
.cw2-clean .cb2-addcard--primary span span.text-zinc-500{display:none}
/* Windows (lesson, quiz, assignment, descriptions, remove): the approved clean-look window, T-531 */
.cw2-clean .cb2-win{background:var(--mg-wash,#f7f7f8)!important;border-radius:16px!important;box-shadow:0 0 0 1px rgba(24,24,27,.06),0 24px 60px -12px rgba(24,24,27,.30)!important;color:var(--mg-ink,#18181b)}
@media (min-width:640px){.cw2-clean .cb2-win{max-width:600px!important}}
.cw2-clean .cb2-win .cb2-win-head{padding-left:28px;padding-right:28px}
.cw2-clean .cb2-win .cb2-win-head>div{flex-wrap:wrap}
.cw2-clean .cb2-win .cb2-win-well{width:52px!important;height:52px!important;background:var(--mg-well-flat,#ececee)!important;color:var(--mg-ink2,#3f3f46)!important}
.cw2-clean .cb2-win .cb2-win-well svg{width:24px!important;height:24px!important}
.cw2-clean .cb2-win .cb2-win-title{font-size:22px!important;font-weight:700!important;letter-spacing:-.01em;margin-top:4px!important}
.cw2-clean .cb2-win .cb2-win-sub{font-size:14px!important;line-height:1.5!important;color:var(--mg-ink2,#52525b)!important;opacity:1!important;margin-top:6px!important}
.cw2-clean .cb2-win .cb2-win-body{padding-left:28px!important;padding-right:28px!important}
.cw2-clean .cb2-win .cb2-win-foot{background:var(--mg-paper,#fff)!important;margin-left:-28px!important;margin-right:-28px!important;padding:16px 28px!important;border-top:1px solid color-mix(in srgb,var(--mg-ink,#18181b) 6%,transparent)!important;border-radius:0 0 16px 16px}
.cw2-clean .cb2-win .cb2-btn{height:44px!important;border-radius:10px!important;padding:0 20px!important;font-size:14px!important;font-weight:500!important;box-shadow:0 1px 0 var(--mg-shine,#fff) inset,0 1px 2px rgba(24,24,27,.08),0 4px 10px -4px rgba(24,24,27,.14)}
.cw2-clean .cb2-win .cb2-btn--primary,.cw2-clean .cb2-win .cb2-btn--danger{background:var(--mg-ink,linear-gradient(180deg,#2c2c31,#18181b))!important;color:var(--mg-on-ink,#fff)!important;border:none!important;font-size:15px!important;font-weight:600!important;padding:0 28px!important;box-shadow:0 1px 0 var(--mg-shine,rgba(255,255,255,.18)) inset,0 2px 4px rgba(24,24,27,.22),0 8px 16px -8px rgba(24,24,27,.4)}
.cw2-clean .cb2-win .cb2-btn--primary{background:var(--mg-fill,var(--mg-ink,linear-gradient(180deg,#2c2c31,#18181b)))!important;color:var(--mg-on-fill,var(--mg-on-ink,#fff))!important}
.cw2-clean .cb2-win .cb2-btn--dangerMuted{background:var(--mg-paper,#fff)!important;color:var(--mg-ink2,#3f3f46)!important;border:1px solid color-mix(in srgb,var(--mg-ink,#18181b) 12%,transparent)!important}
.cw2-clean .cb2-win input:not([type=checkbox]):not([type=radio]):not([role=switch]):not([type=range]):not([type=file]),.cw2-clean .cb2-win textarea,.cw2-clean .cb2-win select{background:var(--mg-paper,#fff)!important;border:1px solid var(--mg-line,#e4e4e7)!important;border-radius:8px!important;color:var(--mg-ink,#18181b)}
.cw2-clean .cb2-win input[type=text],.cw2-clean .cb2-win input[type=url],.cw2-clean .cb2-win input:not([type]){min-height:46px;font-weight:500}
.cw2-clean .cb2-win input:focus,.cw2-clean .cb2-win textarea:focus{border-color:var(--mg-ink,#18181b)!important;box-shadow:0 0 0 3px rgba(24,24,27,.08)!important;outline:none!important}
.cw2-clean .cb2-win .cb2-setting{min-height:60px;border-radius:14px!important;padding:10px 14px 10px 16px;gap:14px}
.cw2-clean .cb2-win .cb2-setting .cb2-ico{width:34px;height:34px;border-radius:999px;background:var(--mg-well-flat,#f4f4f5);color:var(--mg-ink2,#3f3f46);align-items:center;justify-content:center}
.cw2-clean .cb2-win .cb2-setting .cb2-set-t{font-size:14.5px!important;font-weight:500!important;color:var(--mg-ink,#18181b)!important}
.cw2-clean .cb2-win .cb2-setting .cb2-set-s{font-size:12.5px!important;color:#71717a!important}
.cw2-clean .cb2-win .cb2-choice{background:var(--mg-paper,linear-gradient(180deg,#fff,#f8f8f8))!important;border:1px solid color-mix(in srgb,var(--mg-ink,#18181b) 9%,transparent)!important;border-radius:14px!important;box-shadow:0 1px 0 var(--mg-shine,rgba(255,255,255,.9)) inset,0 1px 2px rgba(24,24,27,.07),0 6px 14px -6px rgba(24,24,27,.14)}
.cw2-clean .cb2-win .cb2-choice[aria-checked=true]{border:2px solid var(--mg-edge,var(--mg-ink,#18181b))!important;background:var(--mg-paper,#fff)!important}
.cw2-clean .cb2-win .cb2-choice[aria-checked=true]>span:first-child{background:var(--mg-accent,#18181b)!important;border-color:var(--mg-edge,var(--mg-ink,#18181b))!important}
.cw2-clean .cb2-win .rounded-xl.border,.cw2-clean .cb2-win .rounded-2xl.border,.cw2-clean .cb2-win .rounded-lg.border{border-radius:14px!important;border:1px solid color-mix(in srgb,var(--mg-ink,#18181b) 9%,transparent)!important;box-shadow:0 1px 0 var(--mg-shine,rgba(255,255,255,.9)) inset,0 1px 2px rgba(24,24,27,.07),0 6px 14px -6px rgba(24,24,27,.14);background:var(--mg-paper,#fff)}
.cw2-clean .cb2-win .cb2-addcard{border-radius:14px!important}
`;


function move<T>(items: T[], from: number, to: number): T[] {
  if (to < 0 || to >= items.length) return items;
  const next = items.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/*
 * Space to lift, arrows to move, in an outline that holds two kinds of thing.
 *
 * dnd-kit's sortable getter steps to the nearest droppable in the arrow's
 * direction, whatever it is. With modules and lessons in one context that
 * would let a lesson's Down arrow land on the next module's whole card, and a
 * module's land on a lesson inside one. So each kind only sees its own: a
 * module steps between modules, and a lesson steps row by row straight across
 * the border into the next module - plus any EMPTY module, which has no row to
 * step onto and would otherwise be unreachable from the keyboard.
 */
const outlineKeyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const { context } = args;
  const all = context.droppableContainers.getEnabled();
  const kind = context.active?.data.current?.type;
  const rows = all.filter((c) => c.data.current?.type === "lesson");
  const modules = all.filter((c) => c.data.current?.type === "section");
  const keep = kind === "lesson"
    ? [
        ...rows,
        ...modules.filter((m) => !rows.some((r) => r.node.current && m.node.current?.contains(r.node.current))),
      ]
    : modules;
  const subset = new Map(keep.map((c) => [c.id, c] as const));
  const droppableContainers = Object.assign(subset, {
    getEnabled: () => keep,
    toArray: () => keep,
    getNodeFor: (id: UniqueIdentifier) => subset.get(id)?.node.current ?? undefined,
  }) as unknown as typeof context.droppableContainers;
  return sortableKeyboardCoordinates(event, { ...args, context: { ...context, droppableContainers } });
};

/*
 * Vertical only, for both kinds. A module also stays inside the outline, as
 * it always has; a lesson may not be held inside its own list any more,
 * because leaving that list for another module is the point of dragging it.
 */
const outlineModifier: Modifier = (args) => {
  const transform = restrictToVerticalAxis(args);
  if (args.active?.data.current?.type !== "section") return transform;
  return restrictToParentElement({ ...args, transform });
};

/**
 * Drop many files, get many lessons.
 *
 * ── Why this is the headline feature of a course builder ────────────────────
 *
 * It is the difference between a ten-video course taking one gesture and taking
 * thirty clicks: add lesson, name it, open it, choose file, wait, repeat.
 * Thinkific's Content Uploader does exactly this and it is the thing every
 * review of it mentions.
 *
 * ── Sequential, not parallel, and that is deliberate ────────────────────────
 *
 * Ten videos fired at once would compete for the same uplink, so all ten crawl
 * and none finishes: the author watches ten bars at 4% instead of one course
 * filling in. One at a time means lesson three is watchable while lesson eight
 * is still uploading, and the progress line can name the file it is actually on.
 *
 * ── The row exists before its file lands ────────────────────────────────────
 *
 * Each lesson is CREATED first, then its file uploaded to it. So a failed
 * upload leaves a correctly named, correctly ordered lesson with no video,
 * which the author can retry from the row. The alternative - upload first,
 * create on success - loses the ordering when file six fails, because seven
 * and eight have already taken its place.
 */
interface BulkProgress {
    /** 0-100 for the file currently moving. A spinner on 86MB looks hung. */
    percent?: number;
    /** 1-based, for "3 of 10". */
    index: number;
    total: number;
    fileName: string;
}

/**
 * The notices a drop can produce: what is happening, what was skipped, what
 * went wrong, and what is worth a second thought.
 *
 * ── Why these became a component ───────────────────────────────────────────
 *
 * There were four of them and each was a bare <p> with a hex colour, dropped
 * into the page flow between the module cards. So an upload in progress, a
 * rejected worksheet and a failed video all had the same visual weight as the
 * body text around them, and the longest of them read as a paragraph of prose:
 *
 *   "These are heavier than most courses need: Course test video (30MB).mp4.
 *    They will play, but learners on phones will wait longer to start.
 *    Exporting at 1080p would look the same for most of them."
 *
 * Three sentences and a filename, run together on one line, in amber. The
 * filename is the part the author needs to find and it was buried mid-sentence
 * between two clauses of advice.
 *
 * ── The shape ──────────────────────────────────────────────────────────────
 *
 * A headline that says what happened, one quieter line of why, and the
 * FILENAMES as their own rows rather than comma-joined into the prose. That
 * last part is the whole point: a list of files is a list, and writing it as a
 * sentence makes the reader parse grammar to find a filename.
 *
 * Colours come from the vocabulary this file already speaks (the amber of the
 * missing-captions chip, the red of the delete confirm) rather than a new set,
 * so a notice looks like it belongs to the builder it appears in.
 */
const NOTICE_TONES = {
    /* Neutral, not brand. Progress is not an achievement and a brand-coloured
       panel for "something is happening" competes with the actual primary. */
    busy: { bg: "rgba(128,128,128,0.08)", fg: "var(--mg-ink2,#52525b)", bar: "var(--brand-color, #52525b)" },
    caution: { bg: "var(--mg-warn-wash,#fff4de)", fg: "var(--mg-warn,#95681a)", bar: "#95681a" },
    problem: { bg: "var(--mg-danger-wash,#fdecec)", fg: "var(--mg-danger,#b91c1c)", bar: "#b91c1c" },
} as const;

export function UploadNotice({
    tone,
    icon,
    title,
    body,
    files,
    percent,
    trailing,
}: {
    tone: keyof typeof NOTICE_TONES;
    icon: React.ReactNode;
    title: string;
    body?: string;
    /** Named, one per row. See the note above: a file list is not a sentence. */
    files?: string[];
    /** 0-100 draws a bar across the foot of the card. */
    percent?: number;
    /** A figure that belongs on the title line, like "82%". */
    trailing?: string;
}) {
    const t = NOTICE_TONES[tone];
    return (
        <div
            className="flex gap-3 rounded-xl px-3.5 py-3"
            style={{ background: t.bg, color: t.fg }}
            role={tone === "problem" ? "alert" : "status"}
        >
            {/* The icon sits on the first LINE, not centred against a block that
                may be four rows tall. */}
            <span className="mt-[1px] shrink-0" aria-hidden="true">{icon}</span>
            <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                    <p className="m-0 text-[13px] font-semibold leading-snug">{title}</p>
                    {trailing && (
                        <span className="shrink-0 text-[12px] font-semibold tabular-nums opacity-80">{trailing}</span>
                    )}
                </div>
                {body && <p className="m-0 mt-1 text-[12.5px] leading-relaxed opacity-80">{body}</p>}
                {files && files.length > 0 && (
                    <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0">
                        {files.map((f) => (
                            /* TRUNCATED, with the full name on `title`. A
                               filename can be arbitrarily long and have no
                               spaces to wrap at, so left alone it pushes the
                               card wider than the column it sits in. The head
                               of the name is the identifying part. */
                            <li
                                key={f}
                                className="truncate rounded-md px-2 py-1 text-[12px] font-medium"
                                style={{ background: "color-mix(in srgb, currentColor 10%, transparent)" }}
                                title={f}
                            >
                                {f}
                            </li>
                        ))}
                    </ul>
                )}
                {percent !== undefined && (
                    /* A real bar. The figure alone cannot be read at a glance,
                       and an 86MB upload behind a line of text looks hung. */
                    <span
                        className="mt-2.5 block h-[3px] w-full overflow-hidden rounded-full"
                        style={{ background: "color-mix(in srgb, currentColor 18%, transparent)" }}
                    >
                        <span
                            className="block h-full rounded-full transition-[width] duration-300 ease-out"
                            style={{ width: `${Math.max(2, percent)}%`, background: t.bar }}
                        />
                    </span>
                )}
            </div>
        </div>
    );
}

/**
 * Paste a link to a video that lives somewhere else.
 *
 * ── Why this sits under the drop zone and not beside it ────────────────────
 *
 * Uploading is the default, and it stays the larger target, because it is the
 * one that keeps a paid course paid. Linking is the alternative for an author
 * who already has the video on YouTube - a real request from a seller - so it
 * reads as the quieter of two options rather than an equal choice.
 *
 * ── The warning is the point, not decoration ───────────────────────────────
 *
 * A linked lesson has NO paywall and cannot have one. Private YouTube videos
 * are not embeddable at all, so the only embeddable options are public and
 * unlisted, and an unlisted URL is a permanent, transferable key: anyone it is
 * pasted to watches forever without buying. Our signed playback URLs and the
 * `locked` contract simply do not apply.
 *
 * That is a real trade an author is entitled to make about their own material,
 * and it was decided they may (2026-10-02). What they are not entitled to is
 * making it by accident, so the warning is stated before they paste, in plain
 * terms, rather than tucked into a tooltip afterwards.
 */
/**
 * Paste a link to a video that lives somewhere else.
 *
 * ── A MODAL, not an inline panel ───────────────────────────────────────────
 *
 * It expanded in place at first, which pushed the module's contents down the
 * page the moment it opened and put a decision - one with a four-line warning
 * attached - inside a row of small secondary controls. The warning is the most
 * consequential sentence in this whole flow and it was competing with "Add a
 * quiz" for attention.
 *
 * A modal is what this app uses when an action needs the reader's whole
 * attention before they commit (see PwywAmountModal, which moved out of a
 * column for the same reason). It also means the warning is read against a
 * dimmed page rather than skimmed past.
 *
 * ── The warning is the feature ─────────────────────────────────────────────
 *
 * A linked lesson has NO paywall and cannot have one. Private YouTube videos
 * are not embeddable at all, so the only embeddable options are public and
 * unlisted, and an unlisted URL is a permanent, transferable key: anyone it is
 * pasted to watches forever without buying.
 *
 * That is a real trade an author may make about their own material, and it was
 * decided they may (2026-10-02). What they must not do is make it by accident,
 * so it is stated before they commit, with what to do instead.
 */
function useBulkUpload(onChanged: () => Promise<void>) {
    const [progress, setProgress] = useState<BulkProgress | null>(null);
    const [failed, setFailed] = useState<string[]>([]);
    /** The first lesson a drop created, so the caller can focus its title. */
    const [firstCreatedId, setFirstCreatedId] = useState<string | null>(null);

    /*
     * ── WHY each failure is now explained, and used to end the run ─────────
     *
     * This used to be `catch { missed.push(file.name) }`. The upload layer
     * built a perfectly good message from the response and this threw it away,
     * so a seller whose 86 MB video was refused by Vercel's 4.5 MB body cap was
     * told only "these did not upload, drop them in again to retry" - advice
     * that could not work, for a reason nothing on the page could state.
     *
     * So the reason is kept. And when the FIRST file fails for a reason that
     * will obviously repeat, the rest of the queue is abandoned rather than
     * marched through: ten files behind a broken connection is ten pointless
     * uploads and a ten-name error, when the honest answer is one sentence.
     */
    const [error, setError] = useState<string | null>(null);
    const [warning, setWarning] = useState<string | null>(null);

    const upload = useCallback(async (sectionId: string, files: File[]) => {
        setFailed([]);
        setFirstCreatedId(null);
        setError(null);
        setWarning(null);
        const missed: string[] = [];
        const heavy: string[] = [];
        let first: string | null = null;
        let lastError: string | null = null;

        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            setProgress({ index: i + 1, total: files.length, fileName: file.name, percent: 0 });
            try {
                /*
                 * The LESSON is created by the server, after the bytes land.
                 *
                 * It used to be created here, first, and an upload that then
                 * failed left a row reading "No video yet". The only advice
                 * given was to try again, so three attempts left three empty
                 * lessons and a wizard refusing to continue for want of a
                 * video. Nothing is written now unless the file arrives.
                 */
                const media = await uploadCourseFile({ sectionId }, file, {
                    /* "01-welcome-final.mp4" -> "Welcome". The server only
                       strips the extension, as a fallback; this is the rule. */
                    title: lessonNameFromFile(file.name),
                    onProgress: (p) => setProgress({
                        index: i + 1, total: files.length, fileName: file.name, percent: p.percent,
                    }),
                });
                if (!first) first = media.lessonId ?? null;

                const heavyFile = overweightVideo(file.size, media.durationSeconds ?? null);
                if (heavyFile) heavy.push(file.name);
            } catch (err) {
                if (err instanceof UploadCancelled) break;
                lastError = err instanceof Error ? err.message : null;
                missed.push(file.name);
            }
        }

        setProgress(null);
        setFailed(missed);
        setError(lastError);
        setFirstCreatedId(first);
        if (heavy.length) setWarning(heavy.join(", "));
        await onChanged();
    }, [onChanged]);

    return { upload, progress, failed, firstCreatedId, error, warning };
}

/**
 * The surface files are dropped onto.
 *
 * Also a button, and that is not belt-and-braces: a drop target that can only
 * be dropped on excludes anyone who cannot drag, which WCAG 2.2 treats as a
 * failure rather than a gap (SC 2.5.7). The click path is the same code.
 */
function DropZone({
    onFiles,
    onRejected,
    disabled,
    title,
    hint,
    compact,
    onActivate,
}: {
    onFiles: (files: File[]) => void;
    /** Names of files that were not videos, so the caller can say so. */
    onRejected?: (names: string[]) => void;
    disabled?: boolean;
    title: string;
    hint?: string;
    compact?: boolean;
    /**
     * What a CLICK does, when it should not be "open the file picker".
     *
     * The builder's card now opens a dialog offering both sources, so clicking
     * it must not jump straight to the file picker and quietly rule the other
     * one out. Dropping is unaffected either way: a file already in hand is an
     * answer to the question the dialog would have asked.
     */
    onActivate?: () => void;
}) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [over, setOver] = useState(false);

    /*
     * ── Only videos become lessons ─────────────────────────────────────────
     *
     * This zone makes a LESSON per file, and a lesson is a video. A PDF
     * dropped here used to become a lesson with nothing to play in it: a row
     * in the syllabus, sold with the course, that opens on an empty player.
     *
     * `accept` on the input is half of it and the weaker half - it filters the
     * file PICKER, which is a hint the browser is free to ignore, and a DROP
     * never consults it at all. So the same rule is applied to the files
     * themselves, on both paths.
     *
     * Rejected files are NAMED rather than counted, because the author needs
     * to know which one to put somewhere else - and the answer is usually "as
     * an attachment inside a lesson", which is where a worksheet belongs.
     */
    const take = (list: FileList | null) => {
        const files = Array.from(list ?? []);
        if (!files.length) return;
        const videos = files.filter(isVideoFile);
        const rejected = files.filter((f) => !isVideoFile(f));
        if (rejected.length) onRejected?.(rejected.map((f) => f.name));
        if (videos.length) onFiles(videos);
    };

    return (
        <div
            /* Read by CB2_CSS: the compact card is the v2 add card, and like
               every add card it does not lift or tilt while it cannot be
               pressed (a drop already running). */
            data-disabled={disabled ? "" : undefined}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) take(e.dataTransfer.files); }}
            /*
             * Three states, not two, and they have to be distinguishable at a
             * glance while a file is under the cursor:
             *
             *   rest      quiet dashed outline on the page's own grey
             *   hover     border firms up, surface lifts to white, icon grows
             *   dragover  the brand colour, a tinted fill, and a ring
             *
             * The dragover state is the one that matters: somebody holding a
             * file needs to know THIS is the thing that will catch it, and a
             * border that only darkens a shade does not say so. It is also the
             * state nobody sees by accident, so it can be loud.
             */
            /*
             * The SAME radius token AddCard uses, not a fixed 16px.
             *
             * These sit side by side - "Add lessons" beside "Add a quiz", with
             * "Add module" under them - and this one was `rounded-2xl` while
             * the others follow `--button-radius`. On any community whose
             * button radius is not 16px the three cards in one row had three
             * different corners; on Cobuntu, at 8px, it is plainly visible.
             */
            /*
             * The compact one is the v2 "add" card (see CB2_CSS): it sits in a
             * row with "Add a quiz" and has to be the same object. Its own
             * dragover state below still wins over the dashed line at rest.
             */
            className={`group border-dashed transition-all duration-150 ${
                compact
                    ? "cb2-add"
                    : `rounded-[var(--button-radius,1rem)] border-[1.5px] px-5 py-9 text-center ${
                          over
                              ? "bg-[rgba(0,0,0,0.03)]"
                              : "border-zinc-300 bg-zinc-50/70 hover:border-zinc-400 hover:bg-white hover:shadow-[0_10px_24px_-18px_rgba(60,40,30,0.55)]"
                      }`
            } ${disabled ? "opacity-50" : "cursor-pointer"}`}
            /*
             * The dragover ring is an inline box-shadow, not a Tailwind `ring`
             * class. The brand colour is a CSS variable, and Tailwind cannot
             * apply an opacity modifier to an arbitrary var - `ring-[color:var
             * (--brand-color)]/25` compiles to something that does not carry
             * the alpha, so the ring came out either solid or absent depending
             * on the build. color-mix keeps the tint and keeps the variable.
             */
            style={
                over
                    ? {
                          borderColor: "var(--brand-color, #18181b)",
                          boxShadow: "0 0 0 3px color-mix(in srgb, var(--brand-color, #18181b) 22%, transparent)",
                      }
                    : undefined
            }
            onClick={() => { if (disabled) return; if (onActivate) onActivate(); else inputRef.current?.click(); }}
        >
            <input
                ref={inputRef}
                type="file"
                multiple
                // The types the SERVER takes, same list the per-lesson video
                // input uses: what a browser plays without a transcode step.
                accept="video/mp4,video/webm,video/quicktime"
                className="hidden"
                onChange={(e) => {
                    // Cleared so the same selection fires change again, which is
                    // what a retry after a failure depends on.
                    const list = e.target.files;
                    take(list);
                    e.target.value = "";
                }}
            />
            {/*
              * The icon tile grows on hover and again while a file is over it,
              * so the zone reacts before anything is dropped.
              *
              * The compact one wears the SAME tile as AddCard - 32px, zinc-100,
              * darkening and growing on hover - because it sits in a row with
              * "Add lesson" and "Add a quiz" and is the same kind of offer.
              * Without it, the third button in a row of three was the one with
              * no icon and no lift, which read as a disabled label.
              */}
            <span
                className={
                    compact
                        ? `cb2-bub cb2-tone-accent ${over ? "scale-110" : ""}`
                        : `mx-auto mb-2.5 grid h-12 w-12 place-items-center rounded-2xl bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.05)] transition-transform duration-200 ${
                              over ? "scale-110" : "group-hover:scale-105"
                          }`
                }
                aria-hidden="true"
            >
                <Upload size={compact ? 18 : 19} strokeWidth={compact ? 1.9 : 2} className={compact ? undefined : "text-zinc-400"} />
            </span>
            <span className={compact ? "flex min-w-0 flex-col gap-0.5" : undefined}>
                <button
                    type="button"
                    disabled={disabled}
                    onClick={(e) => { e.stopPropagation(); if (onActivate) onActivate(); else inputRef.current?.click(); }}
                    className={`bg-transparent border-none p-0 ${
                        compact ? "block text-left text-[14.5px] font-semibold text-zinc-900" : "text-sm font-semibold"
                    } ${disabled ? "" : "cursor-pointer"}`}
                    style={compact ? undefined : { color: "var(--text-color)" }}
                >
                    {title}
                </button>
                {hint && (
                    <span className={compact ? "block text-[12.5px] leading-[1.4] text-zinc-500" : "mt-1 block text-xs opacity-55"}>
                        {hint}
                    </span>
                )}
            </span>
        </div>
    );
}

/**
 * Both ways to put a video in a course, in one dialog.
 *
 * ── Why they were merged ────────────────────────────────────────────────────
 *
 * There used to be a drop zone with a second, quieter button underneath it:
 * "Or link a video you have online". That shape says the two are not the same
 * kind of thing, and ranks them before the author has said what they have. An
 * author whose video is already on YouTube read the big target first, and the
 * small grey line under it last, if at all.
 *
 * They ARE the same thing: both answer "where is the video". So the card asks
 * the question and this dialog holds both answers, side by side, neither of
 * them a footnote to the other.
 *
 * ── The two halves commit differently, on purpose ───────────────────────────
 *
 * Choosing a file IS the decision - the upload starts and the dialog closes,
 * because a confirm step after a file picker is a second click for a choice
 * already made. A link is typed, so it can be half-typed, and it needs a
 * moment where it is checked against YouTube before it becomes a lesson. That
 * is what the footer's primary is for, and why it reads on the link rather
 * than on the dialog as a whole.
 */
export function AddVideoLessonModal({
    open,
    onClose,
    target,
    onAdded,
    onFiles,
    onRejected,
    title,
    confirmLabel,
}: {
    open: boolean;
    onClose: () => void;
    /**
     * Override the heading and the confirm button.
     *
     * Passed by the lesson sheet, where this dialog is REPLACING one video
     * rather than adding a lesson: headed "Add a video lesson" with a confirm
     * reading "Add this lesson", it would describe an action that is not the
     * one about to happen. Left out, the add-a-lesson copy stands.
     */
    title?: string;
    confirmLabel?: string;
    /** A section, a lesson, or a way to make the section that does not exist yet. */
    target: UploadTarget | (() => Promise<UploadTarget>);
    onAdded: () => Promise<void>;
    /**
     * Present only where uploading is one of the answers. The per-lesson strip
     * passes nothing, and the dialog is then the link form alone.
     */
    onFiles?: (files: File[]) => void;
    onRejected?: (names: string[]) => void;
}) {
    const t = useTranslations("learning.builder");
    const [url, setUrl] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    /*
     * Whether this is the dialog with both answers in it, or the link form on
     * its own. It changes what the dialog is CALLED, not just what it shows:
     * headed "Add a video lesson" and subtitled "Upload a file, or..." with no
     * upload half on screen, it promises something it does not offer. Caught by
     * rendering it, not by reading it.
     */
    const both = !!onFiles;

    /* Nothing survives a close. A URL left in the field reappears next time
       against a different module, which is a lesson in the wrong place. */
    useEffect(() => {
        if (!open) { setUrl(""); setError(null); }
    }, [open]);

    const submit = async () => {
        if (!url.trim() || busy) return;
        setBusy(true);
        setError(null);
        try {
            /*
             * The RUNTIME, read from a throwaway player before submitting.
             *
             * oEmbed does not report duration, so without this a linked lesson
             * stores none and a course mixing uploaded and linked lessons shows
             * "12 min" on some rows and nothing on others. Best effort: if it
             * cannot be read the link still goes through, and the syllabus is
             * simply quiet about length.
             */
            const durationSeconds = (await readYoutubeDuration(url.trim())) ?? undefined;
            const resolved = typeof target === "function" ? await target() : target;
            await linkLessonVideo(resolved, { url: url.trim(), durationSeconds });
            onClose();
            await onAdded();
        } catch (err) {
            /* The server's words. It distinguishes "that is not a YouTube link"
               from "YouTube will not confirm that video", and the second is the
               one that tells an author their video is private or has embedding
               turned off - which they cannot see from their own browser,
               because they are signed in as its owner. */
            setError(err instanceof Error ? err.message : t("linkFailed"));
        } finally {
            setBusy(false);
        }
    };

    return (
        <ModalSheet
            open={open}
            onClose={onClose}
            busy={busy}
            icon={<Film />}
            title={title ?? (both ? t("addVideoTitle") : t("linkVideoLabel"))}
            subtitle={both ? t("addVideoSubtitle") : t("linkVideoExplainer")}
            closeLabel={t("close")}
            footer={
                <SheetFooterButtons
                    onCancel={onClose}
                    onConfirm={() => void submit()}
                    cancelLabel={t("close")}
                    confirmLabel={busy ? t("linkVideoBusy") : (confirmLabel ?? t("linkVideoConfirm"))}
                    confirmDisabled={!url.trim()}
                    busy={busy}
                />
            }
        >
            {both && onFiles && (
                <>
                    <DropZone
                        onFiles={(files) => { onFiles(files); onClose(); }}
                        onRejected={onRejected}
                        disabled={busy}
                        title={t("addVideoUploadTitle")}
                        /* The existing hint, which is already translated in
                           every locale and says exactly what this zone does.
                           A new key here would have shipped as English. */
                        hint={t("addLessonHint")}
                    />

                    {/* A labelled rule, not a heading. The two halves are peers,
                        and a second <h3> under the dialog's own title would rank
                        one of them. */}
                    <div className="my-4 flex items-center gap-3" aria-hidden="true">
                        <span className="h-px flex-1" style={{ background: "rgba(128,128,128,0.2)" }} />
                        <span className="text-[12.5px] font-medium" style={{ color: "var(--text-color)", opacity: 0.45 }}>
                            {t("addVideoOr")}
                        </span>
                        <span className="h-px flex-1" style={{ background: "rgba(128,128,128,0.2)" }} />
                    </div>
                </>
            )}

            {/* The field's own heading, which exists to separate it from the
                upload half. On its own the dialog's title already says this,
                and repeating it is the same words twice in 40px. */}
            {both && (
                <label className="mb-1.5 block text-[13px] font-semibold" style={{ color: "var(--text-color)" }}>
                    {t("linkVideoLabel")}
                </label>
            )}
            <input
                type="url"
                inputMode="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !busy) { e.preventDefault(); void submit(); } }}
                placeholder={t("linkVideoPlaceholder")}
                aria-label={t("linkVideoLabel")}
                className="w-full px-3.5 text-[15px] outline-none"
                style={{
                    border: "1px solid rgba(128,128,128,0.2)",
                    borderRadius: "var(--input-radius, 8px)",
                    background: "var(--bg-color)",
                    color: "var(--text-color)",
                    minHeight: 48,
                }}
            />

            {/*
              * ── The warning ────────────────────────────────────────────────
              *
              * It was four lines of amber prose. A paragraph in a warning
              * colour reads as an error the reader has already caused, and
              * amber on white is the hardest text in the dialog to actually
              * read - so the one thing that most needed reading was the thing
              * people skimmed.
              *
              * The SIGNAL is the icon and a short bold line; the explanation is
              * ordinary ink at reading contrast. Nothing has gone wrong here,
              * so nothing should look like it has: this is a consequence being
              * explained before a choice.
              */}
            <div className="mt-3 flex gap-3 rounded-xl p-3" style={{ background: "rgba(128,128,128,0.07)" }}>
                <Unlock size={16} strokeWidth={2} aria-hidden="true" className="mt-[1px] shrink-0" style={{ color: "var(--mg-warn,#95681a)" }} />
                <div className="min-w-0">
                    <p className="m-0 text-[13px] font-semibold" style={{ color: "var(--text-color)" }}>
                        {t("linkVideoWarnTitle")}
                    </p>
                    <p className="m-0 mt-1 text-[12.5px] leading-relaxed" style={{ color: "var(--text-color)", opacity: 0.65 }}>
                        {t("linkVideoWarning")}
                    </p>
                </div>
            </div>

            {error && <p className="m-0 mt-2 text-[12.5px]" style={{ color: "var(--mg-danger,#b91c1c)" }}>{error}</p>}
        </ModalSheet>
    );
}

/**
 * The card that asks "where is the video", and the dialog it opens.
 *
 * Still a drop target: a file already dragged over the page is an answer, and
 * making that person open a dialog to say it again would be a step added for
 * the sake of symmetry. Clicking opens the dialog, because a click means the
 * answer has not been given yet.
 */
function AddLessonCard({
    target,
    onFiles,
    onRejected,
    onAdded,
    disabled,
}: {
    target: UploadTarget | (() => Promise<UploadTarget>);
    onFiles: (files: File[]) => void;
    onRejected?: (names: string[]) => void;
    onAdded: () => Promise<void>;
    disabled?: boolean;
}) {
    const t = useTranslations("learning.builder");
    const [open, setOpen] = useState(false);

    return (
        <>
            <DropZone
                compact
                onFiles={onFiles}
                onRejected={onRejected}
                disabled={disabled}
                title={t("addLessonCardTitle")}
                hint={t("addLessonCardHint")}
                onActivate={() => setOpen(true)}
            />
            <AddVideoLessonModal
                open={open}
                onClose={() => setOpen(false)}
                target={target}
                onAdded={onAdded}
                onFiles={onFiles}
                onRejected={onRejected}
            />
        </>
    );
}

/**
 * One thing you can open, as a row: icon, label, what is in it, chevron.
 *
 * Copied in shape from ProductForm's detail rows (the "Add description / Add
 * tags / Choose a category" stack on the step before this one) so the course
 * wizard answers "there is a setting here" the way the rest of the wizard
 * already does. Same lift on hover, same chevron nudge, same check-in-a-brand-
 * circle once it is filled.
 *
 * `bg-white` rather than ProductForm's `bg-zinc-50`, because inside a section
 * card the page's grey IS the card, and a grey row on a grey card is invisible.
 */
function SettingRow({
  icon,
  label,
  preview,
  done,
  onClick,
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  /** What is currently in it, one line, shown under the label. */
  preview?: string;
  done?: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      /* The v2 wizard tile (see CB2_CSS), the same row every v2 step uses for
         "there is a setting here, and it opens". */
      className="group cb2-tile cb2-setting disabled:cursor-default disabled:opacity-50"
    >
      {done ? (
        <span
          className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full text-white"
          style={{ background: "var(--brand-color, #cc8450)" }}
          aria-hidden="true"
        >
          <Check size={12} strokeWidth={3.5} />
        </span>
      ) : (
        <span className="cb2-ico">{icon}</span>
      )}
      <span className="min-w-0 flex-1">
        <span className={`cb2-set-t block truncate text-[15px] font-medium ${done ? "text-zinc-900" : "text-zinc-600"}`}>
          {label}
        </span>
        {preview && <span className="cb2-set-s block truncate text-[13px] text-zinc-500">{preview}</span>}
      </span>
      <ChevronRight
        size={16}
        className="shrink-0 text-zinc-400 transition-transform duration-150 group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </button>
  );
}

/**
 * The start of a description as plain text, for a row's preview: no markdown
 * marks, no tags, a mention as @Name, images dropped. The shared helper does
 * not touch `document`, so it is safe in the server render.
 */
export function plainSnippet(html: string, max = 90): string {
  const text = htmlToPlainText(html);
  return text.length > max ? `${text.slice(0, max).trimEnd()}...` : text;
}

/** Text input that commits on blur, so a rename is not a write per keystroke. */
function InlineText({
  value,
  placeholder,
  onCommit,
  className,
  selectOnMount,
}: {
  value: string;
  placeholder?: string;
  onCommit: (next: string) => void;
  className?: string;
  /**
   * Focus this field and select what is in it, once, on mount.
   *
   * Set on the first lesson a bulk drop created. The name came from a
   * filename, so it is a guess: selecting it means accepting the guess costs
   * nothing and replacing it costs one keystroke rather than a click, a
   * select-all and a delete. Only the FIRST, because stealing focus into row
   * six while somebody is typing in row one is worse than not helping at all.
   */
  selectOnMount?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!selectOnMount) return;
    ref.current?.focus();
    ref.current?.select();
    // Mount only: re-running would yank focus back on every parent re-render,
    // and this component re-renders on each keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /*
   * Follow the value when it changes from somewhere else.
   *
   * The draft used to be seeded once and never again, which was harmless while
   * a title had exactly one field. A lesson's name is now editable in TWO
   * places - its row and its dialog - so renaming it in one left the other
   * showing the old name until the row remounted, which it does not: the list
   * is keyed by lesson id and a refresh re-renders it in place.
   *
   * Guarded on focus. Resetting the draft under somebody's cursor would wipe
   * what they are halfway through typing, and this component re-renders on
   * every keystroke while a parent refresh is in flight.
   */
  useEffect(() => {
    if (ref.current && document.activeElement === ref.current) return;
    setDraft(value);
  }, [value]);
  return (
    <input
      ref={ref}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      /*
       * Committed on blur and on Enter, never on change. A PATCH per keystroke
       * would put a course title through thirty writes and race its own
       * responses, so the last one to land could be the shortest prefix.
       */
      onBlur={() => draft !== value && onCommit(draft.trim())}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") setDraft(value);
      }}
      className={`bg-transparent border-none outline-none ${className ?? ""}`}
      style={{ color: "var(--text-color)" }}
    />
  );
}

/**
 * The description on a section or a lesson.
 *
 * ── Why this is a rich-text field and not a textarea ───────────────────────
 *
 * Both columns have existed since the first migration and nothing ever wrote
 * to them, so every course shipped as a list of bare titles. What an author
 * needs to say here - what this chapter covers, what to have open while you
 * watch, a link to the repo - is the same kind of writing the product
 * description takes, and that is Quill everywhere else in this app. A second,
 * plainer editor for the same job would mean a course whose overview is
 * formatted and whose lessons are not.
 *
 * ── Why the editor lives in a dialog ───────────────────────────────────────
 *
 * In the row, it is READ ONLY: nothing, or the prose itself. Writing opens a
 * dialog. Two reasons. Quill is a heavy dynamic import with a visible
 * toolbar, and a course with six sections and twenty lessons would otherwise
 * mount twenty-six of them. And an editor that expands in place pushes the
 * rest of the outline a screenful down, so you lose sight of the course while
 * writing about it. The page is for arranging lessons; a wall of toolbars is
 * not an arrangement.
 *
 * ── Why it saves on an explicit Save ───────────────────────────────────────
 *
 * Unlike InlineText, which commits on blur. Blur inside a Quill surface fires
 * when you reach for the bold button, and a field that writes to the server
 * every time the caret leaves the text would turn one paragraph into a dozen
 * PATCHes. Escape discards, which is the other half of that bargain.
 */
/**
 * The editor itself: a rich-text surface and the two buttons that end it.
 *
 * Separate from the row that opens it, because there are now two places the
 * same editor has to appear and they do not agree on what surrounds it. From
 * the outline a module's description opens a dialog of its own. From inside a
 * lesson or quiz dialog it is step 2 of THAT dialog, which already has a
 * header and a way back and must not grow a second one.
 */
export function DescriptionEditor({
  value,
  placeholder,
  disabled,
  cancelLabel,
  onCancel,
  onSave,
}: {
  value: string | null;
  placeholder: string;
  disabled?: boolean;
  /**
   * What the leave-without-saving button says. It defaults to "Cancel",
   * which is right when this editor IS the dialog: the button closes the
   * whole thing. As step 2 of a lesson dialog it closes nothing, it returns
   * you to step 1, so there it says "Back" instead. Same behaviour either
   * way - only the promise the word makes about where you land differs.
   */
  cancelLabel?: string;
  onCancel: () => void;
  onSave: (next: string | null) => void;
}) {
  const t = useTranslations("learning.builder");
  const [draft, setDraft] = useState(value ?? "");
  return (
    /*
      * The editor FILLS the sheet (MarkdownEditor `fill`): growing only to its
      * ~200px cap left the rest of the sheet empty. The buttons ride in the
      * editor's own bottom row (`actions`), next to Add image and the
      * counter, so the sheet has one row under the text instead of two -
      * the same layout as the event and product description dialogs.
      *
      * Buttons stay right-aligned and each only as wide as its own word.
      * Save was `flex-1` once, which made a 600px bar of one of two actions.
      */
    <div className="flex min-h-[min(52vh,420px)] flex-1 flex-col pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <MarkdownEditor
        fill
        value={draft}
        onChange={setDraft}
        placeholder={placeholder}
        actions={
          <>
            <ModalButton onClick={onCancel}>{cancelLabel ?? t("cancelDescription")}</ModalButton>
            <ModalButton
              tone="primary"
              disabled={disabled}
              onClick={() => {
                const markdown = draft.trim();
                onSave(markdownIsEmpty(markdown) ? null : markdown);
              }}
            >
              {t("saveDescription")}
            </ModalButton>
          </>
        }
      />
    </div>
  );
}

function DescriptionField({
  value,
  onSave,
  disabled,
  addLabel,
  placeholder,
  modalTitle,
}: {
  value: string | null;
  onSave: (next: string | null) => void;
  disabled?: boolean;
  /** What the empty state offers, e.g. "Describe this section". */
  addLabel: string;
  placeholder: string;
  /** The dialog's heading, e.g. "Lesson description". */
  modalTitle: string;
}) {
  const t = useTranslations("learning.builder");
  const [editing, setEditing] = useState(false);

  if (!editing) {
    /*
     * A full-width row, the same one the wizard's own step before this uses
     * for "Add description" / "Add tags" / "Choose a category".
     *
     * It was a small pencil link with the prose rendered beside it, which made
     * a written description look like body copy that happened to have an edit
     * button, and an unwritten one look like a caption. The row says "there is
     * a thing here, it is either filled or it is not, and it opens" - and the
     * course wizard now answers that question in the same shape as the two
     * steps around it.
     */
    return (
      <SettingRow
        icon={<FileText size={17} aria-hidden="true" />}
        label={value ? t("descriptionLabel") : addLabel}
        preview={value ? plainSnippet(value) : undefined}
        done={!!value}
        disabled={disabled}
        onClick={() => setEditing(true)}
      />
    );
  }

  /*
   * Writing happens in a dialog, not in the row.
   *
   * Inline, a Quill toolbar and its editing surface pushed the lessons below
   * it a screenful down, so writing one paragraph meant losing sight of the
   * outline you were writing it for. The dialog also gives the editor a width
   * that is actually comfortable to write in - inline it inherited whatever
   * was left inside a nested lesson panel.
   */
  return (
    <BuilderModal title={modalTitle} icon={<AlignLeft />} onClose={() => setEditing(false)} closeLabel={t("close")}>
      <DescriptionEditor
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onCancel={() => setEditing(false)}
        onSave={(next) => { setEditing(false); onSave(next); }}
      />
    </BuilderModal>
  );
}

/**
 * The languages a caption file can be marked as, as BCP 47 codes.
 *
 * Captions used to be tagged through window.prompt, where the author typed a
 * code. A browser dialog is off the table here (it cannot be styled, it blocks
 * the page, and some in-app browsers drop it entirely, which silently skipped
 * the upload), so the choice is a picker. English first because it is the
 * default; the rest are the interface languages the apps ship, which is where
 * an author's teaching language most likely is.
 */
export const CAPTION_LANGUAGES = [
  "en", "pt-PT", "pt-BR", "es", "fr", "de", "it", "nl", "ca", "cs", "da", "el",
  "fi", "hu", "ja", "ko", "no", "pl", "ro", "ru", "sv", "tr", "uk", "zh",
] as const;

/**
 * The picker's options, named in the AUTHOR's language by Intl.DisplayNames.
 *
 * The names come from the browser rather than from the message catalogue, so
 * every locale the apps ship reads them in its own language without 24 new
 * keys. A runtime without DisplayNames shows the code, which is what the old
 * prompt asked for anyway. English stays first (the default); the rest sort by
 * their localized name so type-ahead finds them.
 */
export function captionLanguageOptions(locale: string): SelectOption[] {
  let names: Intl.DisplayNames | null = null;
  /* Only handed on to the case and sort helpers once Intl has accepted it: a
     malformed tag throws a RangeError from those too. */
  let safeLocale: string | undefined;
  try {
    names = new Intl.DisplayNames([locale], { type: "language" });
    safeLocale = locale;
  } catch {
    names = null;
  }
  const label = (code: string) => {
    let name: string | undefined;
    try {
      name = names?.of(code);
    } catch {
      name = undefined;
    }
    if (!name || name === code) return code;
    // Some locales name languages in lower case ("inglês"); a list item leads with a capital.
    return name.charAt(0).toLocaleUpperCase(safeLocale) + name.slice(1);
  };
  const [first, ...rest] = CAPTION_LANGUAGES.map((code) => ({ value: code, label: label(code) }));
  rest.sort((a, b) => a.label.localeCompare(b.label, safeLocale));
  return [first!, ...rest];
}

/**
 * The question part of `captionLanguagePrompt`.
 *
 * That message was written for a typed answer: "What language are these
 * captions in? Use a short code like en or pt-PT." Over a picker the second
 * sentence is wrong, so only the question is shown. Taken from the existing
 * message rather than a new key because the catalogues live in the host apps,
 * in 24 locales; every one of them ends the question with ?, ？ or the Greek ;.
 * A message with none of those is shown whole.
 */
export function captionLanguageQuestion(prompt: string): string {
  const m = prompt.match(/^[\s\S]*?[?？;؟]/);
  return m ? m[0].trim() : prompt;
}

/**
 * One file hanging off a lesson.
 *
 * The kind is carried by an ICON rather than the word "ATTACHMENT" in caps:
 * the row used to lead with a shouted enum value, which told the author what
 * the database calls it and nothing about the file. The name leads now, the
 * icon says what sort of thing it is, and the bin appears on hover so a list
 * of three files is three filenames rather than three delete buttons.
 */
function MediaRow({
  media,
  icon,
  meta,
  onDelete,
}: {
  media: CourseLessonMedia;
  icon: React.ReactNode;
  /** A short qualifier, such as a caption's language. */
  meta?: string;
  onDelete: () => void;
}) {
  const t = useTranslations("learning.builder");
  return (
    <li className="group/file flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-zinc-50">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-zinc-100 text-zinc-500">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate text-[12px]">{media.originalName}</span>
      {meta && (
        <span className="shrink-0 rounded px-1.5 py-0.5 text-[12.5px] font-medium text-zinc-500 bg-zinc-100">
          {meta}
        </span>
      )}
      <button
        type="button"
        onClick={onDelete}
        aria-label={t("removeFile")}
        className="shrink-0 rounded-[var(--button-radius,0.375rem)] border-none bg-transparent p-1 text-zinc-400 cursor-pointer opacity-0 transition-opacity hover:bg-zinc-100 hover:text-zinc-700 group-hover/file:opacity-100 focus:opacity-100"
      >
        <Trash2 size={13} aria-hidden="true" />
      </button>
    </li>
  );
}

function LessonRow({
  lesson,
  sectionId,
  siblingIds,
  index,
  count,
  onChanged,
  selectTitleOnMount,
  isNew,
  onSettled,
  isFree,
  isLastFree,
  onSetBoundary,
  modules,
  lifted,
}: {
  /**
   * Every module of the course with its lessons' ids, so a lesson can be moved
   * to another one without dragging (T-446: reorganising a live course should
   * not mean uploading its videos again). Moving is also the single-pointer
   * alternative to dragging a lesson between modules.
   */
  modules?: Array<{ id: string; title: string; lessonIds: string[] }>;
  lesson: CourseLesson;
  /** The section this lesson sits in. Not on the lesson payload. */
  sectionId: string;
  /** Every lesson id in that section, in current order — reorder writes the
   *  whole list rather than one item's index. */
  siblingIds: string[];
  index: number;
  count: number;
  onChanged: () => Promise<void>;
  /** True for the first lesson a bulk drop just created. */
  selectTitleOnMount?: boolean;
  /**
   * This row was created by "Add a quiz" a moment ago and has not been kept
   * yet: its dialog opens by itself and its footer offers Save and Cancel
   * instead of Close and Remove. See the comment on that footer.
   */
  isNew?: boolean;
  /** The row is no longer new: it was saved, cancelled, or closed. */
  onSettled?: () => void;
  /** This lesson is where the free preview currently ends. */
  isLastFree?: boolean;
  /** Move the whole course's preview boundary. Null means no free preview. */
  onSetBoundary: (lastFreeLessonId: string | null) => void;

  /**
   * Which side of the paywall this row is on RIGHT NOW, which during a drag is
   * not what the server last saved. The row reads this rather than
   * `lesson.isPreview` so the marking follows the line while it is moving.
   */
  isFree?: boolean;

  /**
   * This row is the one in the air in the outline's drag. Comes from the
   * builder, which already tracks the dragged lesson to lay the outline out,
   * and is OR-ed with dnd-kit's own `isDragging` below so the lift shows
   * whichever of the two learns about the drag first.
   */
  lifted?: boolean;

}) {
  const t = useTranslations("learning.builder");
  const tq = useTranslations("learning.quiz");
  const { busy, run } = useBusy();
  /** T-520: homework. A lesson is a video lesson, a quiz or an assignment. */
  const assignment = lesson.assignment ?? null;
  const captionRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  /* 0-100 while a file moves, null when nothing is moving. An 86MB upload
     behind a bare spinner is indistinguishable from a hung page. */
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [uploadWarning, setUploadWarning] = useState<string | null>(null);
  /*
   * "Replace" (or "Add video") opens a DIALOG now, not the operating system's
   * file picker.
   *
   * Going straight to the picker made the button answer only half the
   * question. A video can come from a file OR from a link the author already
   * has online, and the link half lived in a separate control further down the
   * sheet - so the prominent button silently decided the answer, and the other
   * way in was a 11.5px text button somebody had to notice.
   *
   * The dialog it opens is the one the module's own "Add a video lesson" card
   * uses, with both halves, pointed at THIS lesson instead of at the section.
   */
  const [videoPicker, setVideoPicker] = useState(false);

  /**
   * Attach a caption file.
   *
   * The language is asked for rather than guessed. A filename tells you
   * nothing reliable ("captions.vtt", "final.vtt"), and the document locale is
   * the AUTHOR's interface language, which is not necessarily the language they
   * teach in. Guessing wrong puts the wrong flag in a learner's captions menu,
   * and nothing downstream can correct it.
   *
   * It is asked IN the sheet, not through window.prompt: picking the file only
   * stages it, and the card under the Captions row asks for the language
   * (English preselected, the old prompt's default) before anything uploads.
   * Cancel there drops the file, the way dismissing the prompt used to.
   */
  const locale = useLocale();
  const [pendingCaption, setPendingCaption] = useState<{ file: File; language: string } | null>(null);
  const captionOptions = useMemo(() => captionLanguageOptions(locale), [locale]);
  const captionQuestion = captionLanguageQuestion(t("captionLanguagePrompt"));

  const onCaption = (file: File) => {
    setUploadError(null);
    setPendingCaption({ file, language: "en" });
  };

  const uploadPendingCaption = async () => {
    if (!pendingCaption) return;
    const { file, language } = pendingCaption;
    setPendingCaption(null);
    await run(async () => {
      try {
        await uploadLessonMedia(lesson.id, file, { language });
        await onChanged();
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : t("uploadFailed"));
      }
    });
  };

  /**
   * Upload, with the kind decided by the BUTTON rather than by the file.
   *
   * It used to be inferred from the mime type, which meant the control saying
   * "add file" and the control that should have said "add video" were the same
   * control, and what you got depended on what you happened to pick.
   */
  const onFile = async (
    file: File,
    kind: "VIDEO" | "ATTACHMENT",
    /**
     * The media this upload REPLACES, dropped once the new one is stored.
     *
     * Neither route replaces anything on its own: `uploadCourseFile` and
     * `linkLessonVideo` both write a NEW row on the lesson. So "Replace" left
     * the old video sitting there, and since the sheet and the row both read
     * `media.find(kind === "VIDEO")` - the FIRST one - what they went on
     * showing was the video that had just been replaced.
     *
     * Deleted AFTER the upload rather than before it. The other order loses
     * the author's only copy if the new upload then fails, and an upload is
     * exactly where failure is likely: it is the slowest thing on this page
     * and the one with a bucket at the far end.
     */
    replaces?: string | null,
  ) => {
    setUploadError(null);
    setUploadPercent(0);
    await run(async () => {
      try {
        /*
         * Direct to the bucket, not through our API.
         *
         * A video cannot take the multipart route: that request is served by a
         * Next.js route on Vercel, which caps request bodies at 4.5 MB before
         * our code runs. Captions keep the old path deliberately - they are
         * capped at 2 MB, comfortably under it, and the server reads their
         * first bytes to check they really are WebVTT.
         */
        const media = await uploadCourseFile({ lessonId: lesson.id }, file, {
          kind,
          onProgress: (p) => setUploadPercent(p.percent),
        });
        const heavy = kind === "VIDEO"
          ? overweightVideo(file.size, media.durationSeconds ?? null)
          : null;
        /* The BODY only. The notice's own title already says "heavier than most
           courses need", and the sentence this used to hold said it again. */
        setUploadWarning(heavy ? t("noticeHeavyBodyOne", { mbps: Math.round(heavy.mbps) }) : null);
        /* Only now, and only if it is not the row we just wrote. Swallowed
           because a failure here leaves two videos, which is untidy, while
           surfacing it over a successful upload would read as the upload
           having failed. */
        if (replaces && replaces !== media.id) {
          try { await deleteLessonMedia(replaces); } catch { /* already gone */ }
        }
        /*
         * The lesson takes its name from the video - but only while it has not
         * been given one.
         *
         * A lesson created by dropping a file is already named this way
         * (lessonNameFromFile, via the server), so a lesson created some other
         * way and then given a video was the one case that stayed "Lesson
         * title" with a video sitting in it. This closes that.
         *
         * Guarded on the title being EMPTY. Renaming on every upload would
         * mean an author who called their lesson "Centring the clay" and then
         * replaced take 1 with take 2 gets "Take 2", silently, as a side
         * effect of fixing their video - and the name they chose is not
         * recoverable from anything on screen. A guess is worth making when
         * there is nothing to lose and never when there is.
         */
        if (kind === "VIDEO" && !lesson.title.trim()) {
          const named = lessonNameFromFile(file.name);
          if (named) await updateLesson(lesson.id, { title: named });
        }
        await onChanged();
      } catch (err) {
        if (err instanceof UploadCancelled) return;
        /*
         * Surfaced, unlike the other failures on this page. An upload is the
         * one action here where the author has spent real time before the
         * failure, and silently dropping a two-gigabyte video reads as the page
         * ignoring them.
         */
        setUploadError(err instanceof Error ? err.message : t("uploadFailed"));
      } finally {
        setUploadPercent(null);
      }
    });
  };

  /*
   * Collapsed by default, expanded in place.
   *
   * The outline is the thing an author is reasoning about -- what order, what
   * is missing, how long it runs -- and a lesson's own settings are a detour
   * from it. Teachable makes a lesson a whole page and the outline disappears;
   * a drawer covers it. Expanding the row keeps both, which is how Skool does
   * it and why the row below stays a row.
   */
  const [open, setOpen] = useState(false);
  /*
   * A quiz that was just created opens itself.
   *
   * "Add a quiz" used to write a row called "New quiz" into the outline and
   * stop there, so creating a quiz and then WRITING one were two separate
   * discoveries: the author had to work out that the row they had just made
   * was a thing you press. Opening it is the other half of the same action.
   *
   * Keyed on `isNew` rather than done on mount, because the row mounts after a
   * refresh that re-reads the whole course - every row in the section mounts
   * with it.
   */
  useEffect(() => {
    if (isNew) setOpen(true);
  }, [isNew]);

  /*
   * Leaving the sheet of a quiz that was created to open it.
   *
   * Cancel, the X and Escape all land here, so a quiz is added to the course
   * by ONE action and one only: pressing Save. Dismissing the sheet any other
   * way takes the quiz and its lesson back out.
   *
   * This started the other way round - the X and Escape kept it, on the
   * grounds that Escape is pressed by reflex and losing work to it is worse
   * than an empty quiz left lying in the outline. That trades one surprise for
   * another, and the quieter surprise is the wrong one to pick: a sheet with a
   * Save button on it implies nothing is saved until Save, and an X that
   * commits anyway contradicts the footer it sits above.
   *
   * `createQuiz` is always called on a lesson made for it, so the lesson has
   * nothing else in it to keep and goes with the quiz.
   */
  const discardNewQuiz = () => void run(async () => {
    toRoot();
    setOpen(false);
    onSettled?.();
    await deleteLesson(lesson.id);
    await onChanged();
  });
  /*
   * A confirmation REPLACES the sheet that raised it, it does not sit on top.
   *
   * Two dialogs at once means two backdrops, so the sheet underneath dims to
   * roughly the same grey as the page and reads as a third surface nobody
   * asked for; Escape becomes ambiguous; and on a phone the stack is taller
   * than the viewport. It also puts the thing you are about to destroy behind
   * a scrim, which is precisely when you want to see it.
   *
   * So: raising the confirmation closes this sheet, and answering NO puts it
   * back exactly where it was. This flag is what remembers there was something
   * to put back - the row's trash button raises the same confirmation without
   * the sheet ever being open, and that case must not open it on cancel.
   */
  const [reopenAfterConfirm, setReopenAfterConfirm] = useState(false);
  const askDelete = () => {
    setReopenAfterConfirm(open);
    setOpen(false);
    setConfirmDelete(true);
  };
  /** Step 2 of the dialog above: writing this lesson's or quiz's description. */
  /*
   * Which body the sheet is showing.
   *
   * One union rather than a flag per surface, because these are mutually
   * exclusive by construction: the sheet shows exactly one thing, and a pair
   * of booleans can represent "writing the description AND editing question 3"
   * which is not a state that exists.
   */
  const [step, setStep] = useState<
    | { k: "root" }
    | { k: "description" }
    | { k: "marking" }
    | { k: "pickType" }
    | { k: "question"; id: string }
  >({ k: "root" });
  const toRoot = () => setStep({ k: "root" });

  const { quiz, refresh: refreshQuiz, busy: quizBusy, run: quizRun } = useQuizAuthoring(lesson.quizId);
  const createQuestion = useCreateQuestion(lesson.quizId, refreshQuiz);
  const currentQuestion =
    step.k === "question" ? quiz?.questions.find((q) => q.id === step.id) ?? null : null;

  /*
   * Drag to reorder, with the chevrons kept as the other way to do it.
   *
   * WCAG 2.5.7 is explicit that anything achievable by dragging must also be
   * achievable without, so the buttons are not a fallback to be removed later
   * - they are half of the requirement. dnd-kit's KeyboardSensor gives a third
   * path (space to lift, arrows to move) for free.
   *
   * The handle is its own element rather than the whole row, because the row
   * opens the lesson: a row that both opens on tap and drags on press has to
   * guess which one you meant, and it will be wrong often enough to lose an
   * edit or scramble an order.
   */
  /*
   * Tagged, because the outline is ONE DndContext holding both modules and
   * lessons, and the context has to know which kind it is carrying to decide
   * what it may land on. See OUTLINE_DRAG in CourseBuilder.
   */
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: lesson.id,
    data: { type: "lesson" },
  });
  /** The row's delete, waiting on an answer. */
  const [confirmDelete, setConfirmDelete] = useState(false);

  const video = lesson.media.find((m) => m.kind === "VIDEO");
  const captions = lesson.media.filter((m) => m.kind === "CAPTION");
  /*
   * Attachments are everything that is neither the video nor a caption. A
   * caption counted as an attachment would tell an author their lesson has a
   * downloadable file, and send them looking for a .vtt in the downloads list.
   */
  const attachments = lesson.media.filter((m) => m.kind !== "VIDEO" && m.kind !== "CAPTION");
  /*
   * SECONDS, not minutes, and not rounded on the way in.
   *
   * This was `Math.round(durationSeconds / 60)`, so every clip under 30
   * seconds came out as 0 and the row said "0 min" the moment its upload
   * finished - which reads as an upload that failed, on the one pill an author
   * comes back to the outline to check. `durationLabel` prints seconds
   * below a minute and whole minutes above it.
   *
   * `|| null` rather than `?? null` on purpose: a stored 0 means the duration
   * is not known (nothing we accept is genuinely zero seconds long), so it
   * takes the "no video yet" branch below rather than printing "0 s".
   */
  const durationSeconds = video?.durationSeconds || null;
  const isLifted = !!lifted || isDragging;

  return (
    <li
      ref={setNodeRef}
      className="list-none"
      data-free={isFree ? "true" : undefined}
      /*
       * What the boundary drag aims at. `elementFromPoint` gives whatever tiny
       * span is under the cursor - a chip, a pill, an icon - so the row
       * announces itself on the outermost element and the drag walks up to it.
       */
      data-preview-target={lesson.id}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        /*
         * Above its siblings while it moves, and NOT faded. It used to drop to
         * 60% opacity, which made the one row the author is holding look
         * disabled, the opposite of what is happening to it. The lift is
         * drawn by `cb2-row--lifted` on the card inside instead.
         */
        zIndex: isLifted ? 50 : undefined,
        position: isLifted ? "relative" : undefined,
      }}
    >
      {/*
        * The row is ONE button that opens the lesson, plus reorder controls.
        *
        * It used to expand in place, with an inline title field and a pill
        * that was secretly a switch, so a row was four separate targets and
        * opening one pushed every row below it down the page. Everything you
        * can change about a lesson now lives in its dialog, which leaves the
        * row to do the job a row is good at: say what this lesson is, what
        * state it is in, and open it.
        */}
      {/*
        * White, ringed and lifting on hover: the same card the description row
        * above it wears, because they do the same thing - they open something.
        *
        * It used to be transparent at rest and only turn white under the
        * pointer, so a list of lessons read as plain text on the section's grey
        * and nothing said a row was pressable until you were already on it.
        * On a touch screen, where there is no pointer, nothing said it at all.
        */}
      {/*
        * A free row carries a rail down its left, so the preview reads as a
        * contiguous BLOCK at the top of the list rather than as a handful of
        * rows that happen to be marked. That is what the setting actually is.
        *
        * NEUTRAL, not green. The rail and the chip were #18845c, which made
        * this surface the most colourful thing in the product - a success
        * green on an editor where nothing has succeeded, next to a red delete,
        * on a page whose job is to be a quiet workspace. The signal is
        * positional (a continuous edge down one side); it never needed a hue
        * to carry it, and the one accent this page has is the community's own
        * brand, which is not ours to spend on a state marker.
        */}
      {/*
        * The v2 wizard tile: white, a 2px line with a 4px foot. The free rows
        * no longer carry their own rail; the dashed "Free preview ends here"
        * line under the last one is the positional signal, as drawn.
        */}
      <div
        className={`group cb2-tile cb2-row ${isLifted ? "cb2-row--lifted" : ""}`}
      >
        {/*
          * `touch-none` is load-bearing: without it the browser claims the
          * gesture for scrolling and the drag never starts on a phone, which
          * is the case this was added for.
          */}
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={t("dragLesson")}
          /*
           * A 36x44 target that takes up only the 24px the drawing gives it.
           *
           * This is the ONE control on the row whose whole job is to be
           * grabbed and held, and the only way to drag a lesson, so on a phone
           * it cannot be the hardest thing on the row to hit. The v2 look
           * draws a bare 16px glyph in a 24px slot; a 24px-wide button was
           * the size of that slot, a third narrower than the 36px the handle
           * had before the restyle. So the button is 36px wide and gives 6px
           * back on each side (-mx-1.5): the glyph stays exactly where it is
           * drawn, and the extra width lands on the row's own padding and
           * the gap before the icon tile, where nothing else can be pressed.
           */
          className="cb2-grip -mx-1.5 grid h-11 w-9 shrink-0 cursor-grab touch-none place-items-center rounded-lg border-none bg-transparent p-0 active:cursor-grabbing"
        >
          <GripVertical size={16} strokeWidth={2.4} aria-hidden="true" />
        </button>

        {/*
          * ── The row is no longer ONE button ────────────────────────────
          *
          * It was: icon, title and pills all sat inside a single button that
          * opened the lesson dialog, and renaming a lesson or a quiz meant
          * opening that dialog to find the field. A module renames in place
          * on the outline, so its two children renamed somewhere else - the
          * one control that does the same job in all three places was the one
          * that moved.
          *
          * An input cannot live inside a button (nested interactive content:
          * the browser will not reliably focus it, and a screen reader reads
          * the button's label over it), so the title had to come OUT of the
          * button for it to be a field at all. What is left inside is the
          * pills and the chevron - still a real target, still the last mark
          * in the row, which is what makes it read as "this opens".
          *
          * The icon moves out with it. It is aria-hidden decoration either
          * way, and it belongs beside the name it describes rather than
          * inside the control next to it.
          */}
          {/*
            * What kind of thing this row is, before its name.
            *
            * A quiz announced itself with a pill on the far right, a video
            * lesson and a notes-only lesson announced nothing at all, and the
            * only way to tell a lesson with a video from one without was to
            * read a grey "No video yet" three columns over. The icon puts the
            * answer where the eye starts: film for a video lesson, paperclip
            * for one that is only files, a list for a quiz, and the document
            * for a lesson that is so far just a title.
            */}
          <span
            className={`cb2-bub cb2-bub--sm ${lesson.quizId ? "cb2-tone-quiz" : assignment ? "cb2-tone-assignment" : "cb2-tone-accent"}`}
            aria-hidden="true"
          >
            {/* Two kinds, because a section holds two kinds. A lesson with
                no video yet is still a lesson - its status says the video is
                missing - not a third sort of thing. */}
            {lesson.quizId ? <CircleHelp size={17} strokeWidth={1.9} />
              : assignment ? <ClipboardList size={17} strokeWidth={1.9} />
                : <Film size={17} strokeWidth={1.9} />}
          </span>

        {/*
          * The name, typeable where it is read.
          *
          * Same control and same treatment as a module's title one level up -
          * a fill and a hairline AT REST, not on hover - so the thing that
          * renames something looks identical at all three levels of the
          * outline. zinc-50 rather than the module field's white, because the
          * row underneath it is already white and a white box on white is not
          * a field; it is the module header's relationship inverted, for the
          * same reason.
          *
          * Smaller and only semibold: a lesson title is not a chapter
          * heading, and it sits inside one.
          */}
        <span className="cb2-lessoncol flex min-w-0 flex-1 flex-col gap-1.5">
        <InlineText
          value={lesson.title}
          /* A quiz's empty-name placeholder is the name it was created
             with, which is already translated everywhere; a separate "Quiz
             title" string would be a new key in 24 files saying the same
             thing. */
          placeholder={lesson.quizId ? t("newQuiz") : assignment ? t("newAssignment") : t("lessonTitle")}
          onCommit={(title) => title && run(async () => {
            await updateLesson(lesson.id, { title });
            await onChanged();
          })}
          /* The first lesson a bulk drop created: its name came from a
             filename, so it is a guess worth selecting. It used to focus the
             field inside the dialog, which nobody had open. */
          selectOnMount={selectTitleOnMount}
          /*
           * Shape-for-shape the module field's, one level up: same `rounded-xl`,
           * same `px-3 py-2`, same `ring-1 ring-zinc-200`. The padding was
           * `px-2.5` and the ring `/80`, which made a field that was nearly but
           * not quite the one above it - and "nearly" is what reads as a
           * mistake, since the two sit eight pixels apart on the same page.
           *
           * Two differences are kept and both are deliberate: the text is
           * smaller, because a lesson title is not a chapter heading and sits
           * inside one; and the fill is zinc-50 on the row's white, which is
           * the module header's white-on-zinc-50 inverted. A white field on a
           * white row is not a field.
           */
          className="cb2-field cb2-field--row min-w-0 flex-1"
        />
          {/* The one-line description sits under the title, read-only: it is edited in the lesson's own
              window ("Add notes for this lesson"). Absent when the lesson has none. */}
          {lesson.description ? (
            <span className="cb2-lessondesc" data-testid="lesson-row-description">{plainSnippet(lesson.description, 120)}</span>
          ) : null}
        </span>

        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={lesson.quizId ? t("editQuiz") : assignment ? t("editAssignment") : t("editLesson")}
          /*
           * One line, on every width.
           *
           * It used to stack on a phone - icon, then title, then a wrapped
           * strip of pills - which made a row three lines tall and a list of
           * six lessons a page of its own.
           *
           * It fits because the row carries exactly one pill now (see it), so
           * the line is icon + field + one pill + chevron at every width, and
           * the field is the only thing on it that flexes.
           *
           * 44px tall on a phone: it is the control that opens the lesson and
           * it no longer has the whole row's width to be found in, so it gets
           * the height a thumb needs instead.
           */
          className="flex h-11 shrink-0 items-center gap-2.5 rounded-lg border-none bg-transparent px-1 text-left cursor-pointer"
          style={{ color: "var(--text-color)" }}
        >
          {/*
            * ONE pill, and only one.
            *
            * The row used to carry four: upload state or runtime, whether it
            * has captions, how many attachments, and which side of the paywall
            * it is on. That was readable while the title was static text - and
            * stopped being readable the moment the title became a FIELD, which
            * is the one thing on this row you have to be able to aim at. Four
            * shrink-0 pills next to a flex-1 input means the pills win every
            * pixel and the input collapses to a stub, which is exactly what a
            * lesson with no name yet looked like.
            *
            * What is left is the mutually exclusive one - uploading, or a
            * runtime, or "no video yet" - because it is the state an author
            * comes back to the outline to check, and because being mutually
            * exclusive it is always at most one pill wide.
            *
            * The three that went are all still READABLE, just not here:
            * captions and attachments are in the lesson's dialog, a tap away,
            * next to the files they describe. Free-vs-locked keeps its
            * POSITIONAL signal - the rail down the left of a free row, and the
            * boundary line under the last one - which the chip only ever
            * repeated in words.
            */}
          {/* Plain grey words, not a tinted pill: the v2 look keeps colour for
              the icon tiles, so a status reads as a status and not a badge. */}
          {lesson.quizId || assignment ? (
            <span className="shrink-0 text-[12.5px] font-medium text-zinc-500" data-testid="lesson-row-kind">
              {lesson.quizId
                ? (t.has("rowKindQuiz") ? t("rowKindQuiz") : "Quiz")
                : (t.has("rowKindAssignment") ? t("rowKindAssignment") : "Assignment")}
            </span>
          ) : busy ? (
            <span className="shrink-0 text-[12.5px] font-medium" style={{ color: "var(--mg-warn,#95681a)" }}>
              {t("uploading")}
            </span>
          ) : durationSeconds !== null ? (
            <span className="shrink-0 text-[12.5px] tabular-nums text-zinc-500">
              {durationLabel(t, durationSeconds)}
            </span>
          ) : !video ? (
            <span className="shrink-0 text-[12.5px] text-zinc-500">
              {t("noVideo")}
            </span>
          ) : null}
          <ChevronRight
            size={16}
            className="shrink-0 text-zinc-400 transition-transform duration-150 group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </button>

        {/*
          * ── Nothing after the chevron ──────────────────────────────────
          *
          * The row ended with two more controls: a delete, and an "End the
          * free preview here" that set the paywall boundary. Both are gone,
          * and the row now stops at the chevron.
          *
          * The reason is the title. It is a FIELD on this row, and a field is
          * the one thing here you have to be able to aim at and read while you
          * type in it. Everything else on the row is `shrink-0`, so every
          * control kept is width taken from the only element that flexes - and
          * with the pills, the eye and the bin all present the field collapsed
          * to a stub on a lesson that had no name yet, which is precisely when
          * you need it.
          *
          * Where the two went:
          *
          * - DELETE is in the lesson's dialog, in its footer, where it was
          *   before it was moved out here. One tap further, behind the same
          *   confirmation.
          * - THE BOUNDARY keeps both of its other paths. The panel above the
          *   outline sets it to the first lesson, to the end of module one, or
          *   removes it; and the boundary LINE itself drags, up and down the
          *   running order, to any position (usePreviewDrag -> applyBoundary).
          *   Dragging is what the line was given a handle for.
          *
          *   What is gone is the one-press "end it HERE" from a row that is
          *   nowhere near the current line. With no preview set at all there
          *   is no line to drag either, so that case starts at the panel. If
          *   that turns out to be a step too many, the fix belongs in the
          *   panel rather than back on the row.
          *
          * `isLastFree` and `onSetBoundary` went with the button - nothing in
          * here read them once it was gone. The boundary LINE is drawn by the
          * parent, beside this row rather than inside it, and the rail down a
          * free row comes from `isFree`, which stays.
          */}
      </div>

      {open && (
        /*
         * One dialog per lesson, holding everything about it: its name, who
         * can watch it, what it says, and its files - or, for a quiz, its
         * questions. A quiz has no video and no free-preview switch, because a
         * quiz is never a preview: somebody who has not seen the lessons it
         * tests will fail it.
         */
        <BuilderModal
          icon={
            step.k === "description" ? <AlignLeft />
              : step.k === "marking" ? <Gauge />
                : assignment ? <ClipboardList />
                  : lesson.quizId || isNew || step.k !== "root" ? <CircleHelp /> : <FileText />
          }
          title={
            step.k === "description"
              ? lesson.quizId ? t("quizDescriptionTitle") : assignment ? t("assignmentInstructionsTitle") : t("lessonDescriptionTitle")
              : step.k === "marking"
                ? tq("gatingTitle")
                : step.k === "pickType"
                  ? tq("addQuestion")
                  : step.k === "question"
                    /* The kind, so the step says what you are writing. It is
                       DERIVED from the options - there is no type column - so
                       a question whose answers are not True and False reads as
                       the multiple choice it is. */
                    ? currentQuestion &&
                      questionKind(currentQuestion, tq("trueLabel"), tq("falseLabel")) === "boolean"
                      ? tq("typeTrueFalse")
                      : tq("typeMultipleChoice")
                    /* A quiz that was created a second ago is being ADDED,
                       not edited - Save is what will add it, and a sheet
                       headed "Edit quiz" above a Save button describes the
                       wrong action. Only the root step changes: the question
                       and marking steps are the same screens either way. */
                    : isNew ? (assignment ? t("addAssignment") : t("addQuiz"))
                      : lesson.quizId ? t("editQuiz") : assignment ? t("editAssignment") : t("editLesson")
          }
          /* A new quiz is DISCARDED by the X and by Escape, exactly as it is
             by Cancel - only Save adds it. See `discardNewQuiz`. */
          onClose={() => {
            if (isNew) { discardNewQuiz(); return; }
            toRoot();
            setOpen(false);
          }}
          /* Keyed by the step, and by WHICH question, so moving between two
             questions cross-fades rather than swapping the fields underneath
             a cursor that is already in one of them. */
          stepKey={step.k === "question" ? `question:${step.id}` : step.k}
          /* No X on the notes step. Its footer already has Back, and the X
             three centimetres away discards the sheet entirely - two controls
             that look alike, one step apart, doing opposite things. */
          hideClose={step.k === "description"}
          closeLabel={t("close")}
          /*
           * Step 2 is the description. Same sheet, swapped contents - rather
           * than a dialog stacked on a dialog (two backdrops, two Escapes) or
           * an editor that expanded in the body and pushed the questions and
           * files below it off the screen.
           *
           * The way back is the footer's Back button and nothing else. It
           * used to ALSO be a crumb above the heading, which made the sheet
           * carry two controls for one move, at opposite ends, while the
           * page behind it already has a breadcrumb of its own. The footer
           * is where the other decision (Save) is, so it is where the hand
           * already is.
           */
        >
          {step.k === "description" ? (
            <DescriptionEditor
              value={lesson.description}
              placeholder={t("lessonDescriptionPlaceholder")}
              disabled={busy}
              cancelLabel={t("backStep")}
              onCancel={toRoot}
              onSave={(description) => {
                toRoot();
                void run(async () => {
                  await updateLesson(lesson.id, { description });
                  await onChanged();
                });
              }}
            />
          ) : step.k !== "root" && !quiz ? (
            /* A quiz step with nothing read yet. Falling through to the root
               body instead would flash the quiz you came from on the way into
               one of its questions. */
            <p className="m-0 text-[13px] opacity-50">{tq("loading")}</p>
          ) : step.k === "marking" && quiz ? (
            <QuizMarkingEditor
              quiz={quiz}
              busy={quizBusy}
              run={quizRun}
              refresh={refreshQuiz}
              onBack={toRoot}
            />
          ) : step.k === "pickType" && quiz ? (
            <QuestionTypePicker
              busy={quizBusy}
              onBack={toRoot}
              onPick={(kind) =>
                void quizRun(async () => {
                  // Straight into the new question, the way the admin form
                  // builder does: picking a type and then being handed back a
                  // list to find what you just made is a step for nothing.
                  const id = await createQuestion(kind);
                  setStep({ k: "question", id });
                })
              }
            />
          ) : step.k === "question" ? (
            currentQuestion ? (
              <QuestionEditor
                question={currentQuestion}
                busy={quizBusy}
                run={quizRun}
                refresh={refreshQuiz}
                onBack={toRoot}
              />
            ) : (
              /* Deleted from under us, or a stale id. Nothing to edit, so go
                 back rather than render an empty form. */
              <p className="m-0 text-[13px] opacity-50">{tq("loading")}</p>
            )
          ) : (
          <>
          <div className="flex flex-col gap-2.5">
            <InlineText
              value={lesson.title}
              placeholder={t("lessonTitle")}
              onCommit={(title) => title && run(async () => {
                await updateLesson(lesson.id, { title });
                await onChanged();
              })}
              className="w-full h-11 rounded-[10px] border border-solid border-[color-mix(in_srgb,var(--mg-ink,#151515)_12%,transparent)] bg-white px-3 text-[14px] font-semibold focus:outline-none focus:border-[color-mix(in_srgb,var(--mg-ink,#151515)_32%,transparent)]"
              /* The new quiz's name, selected: the sheet opens on the one
                 field the author came to fill. A bulk drop's guessed filename
                 is selected in the ROW's field now instead - that is where it
                 is read, and nobody had this sheet open. */
              selectOnMount={isNew}
            />

            {/* The settings are ONE list with hairlines between them, the way
                every other window lists its rows, not a stack of cards. */}
            <div className="cb2-group">
            {/* The row only OPENS the step; the editor itself is step 2. */}
            <SettingRow
              icon={<FileText size={17} aria-hidden="true" />}
              label={
                lesson.description
                  ? t("descriptionLabel")
                  : lesson.quizId ? t("addQuizDescription") : assignment ? t("addAssignmentInstructions") : t("addLessonDescription")
              }
              preview={lesson.description ? plainSnippet(lesson.description) : undefined}
              done={!!lesson.description}
              disabled={busy}
              onClick={() => setStep({ k: "description" })}
            />

            {/*
              * Where the free preview ends, set from inside the lesson.
              *
              * This has now lived in both places. It began here, moved to the
              * row on the grounds that "the sample stops after this one" only
              * means something next to the lessons it stops before, and is
              * back because the row had to give up every control it had to
              * leave its title field room to be a field.
              *
              * It reads as a TOGGLE rather than a one-way action, which the
              * row version never could: the row hid the button once a lesson
              * was the boundary, so the state had no representation and
              * undoing it meant finding the panel. Here the same line reports
              * which of the two states the lesson is in, and pressing it moves
              * to the other one.
              *
              * The sheet deliberately does NOT close on press. Every other row
              * in it commits in place, and the feedback is local: this line
              * flips to "The free preview ends here" with a tick as soon as
              * the write lands.
              *
              * Never on a quiz - a quiz is not a sample of anything, and
              * somebody who has not seen the lessons it tests will fail it. A
              * quiz INSIDE the free range is fine; it just cannot end it.
              */}
            {/*
              * Captions, as a row rather than as a text button down with the
              * file controls.
              *
              * They are a property of the lesson in the same way its notes
              * are - "what language can people read this in" - and the strip
              * they used to sit in read as operations on the video file. The
              * row also has somewhere to say what is already there, which an
              * 11.5px button never did: the outline's "No captions" pill is
              * gone, so this is now the only place the absence shows.
              *
              * WCAG 1.2.2 is Level A, so a video with no captions is a
              * conformance gap rather than a missing nicety.
              */}
            {!lesson.quizId && video && (
              <SettingRow
                icon={<Captions size={17} aria-hidden="true" />}
                label={captions.length > 0 ? t("hasCaptions") : t("addCaptions")}
                preview={captions.length > 0
                  ? captions.map((c) => c.language ?? "").filter(Boolean).join(", ") || undefined
                  : undefined}
                done={captions.length > 0}
                disabled={busy}
                onClick={() => captionRef.current?.click()}
              />
            )}

            {/*
              * The caption file waiting for its language.
              *
              * Right under the row that opened the file picker, so the answer
              * is asked where the question started. Nothing uploads until Save;
              * Cancel drops the file.
              */}
            {!lesson.quizId && pendingCaption && (
              <div
                role="group"
                aria-label={captionQuestion}
                className="cb2-card flex flex-col gap-2.5 p-3.5"
                data-testid="caption-language-card"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="cb2-ico" aria-hidden="true">
                    <Captions size={17} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{pendingCaption.file.name}</span>
                </div>
                <label htmlFor={`caption-language-${lesson.id}`} className="text-[13.5px] font-medium text-zinc-700">
                  {captionQuestion}
                </label>
                <Select
                  id={`caption-language-${lesson.id}`}
                  variant="wizard"
                  align="start"
                  value={pendingCaption.language}
                  options={captionOptions}
                  onChange={(language) => setPendingCaption((p) => (p ? { ...p, language } : p))}
                  ariaLabel={captionQuestion}
                  disabled={busy}
                  className="w-full"
                  testId="caption-language"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    className="cb2-gbtn"
                    disabled={busy}
                    onClick={() => setPendingCaption(null)}
                  >
                    {t("cancelDescription")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void uploadPendingCaption()}
                    className="inline-flex h-11 items-center justify-center rounded-[10px] border-none px-4 text-[14px] font-semibold text-[color:var(--mg-on-fill,var(--mg-on-ink,#fff))] cursor-pointer transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-40"
                    style={{ background: "var(--mg-fill,var(--mg-ink,#18181b))" }}
                  >
                    {t("saveDescription")}
                  </button>
                </div>
              </div>
            )}

            {!lesson.quizId && (
              <SettingRow
                icon={<Eye size={17} aria-hidden="true" />}
                label={isLastFree ? t("previewEndsHere") : t("endPreviewHere")}
                preview={isLastFree ? t("removePreview") : undefined}
                done={isLastFree}
                disabled={busy}
                onClick={() => onSetBoundary(isLastFree ? null : lesson.id)}
              />
            )}
            </div>
          </div>

          {lesson.quizId ? (
            quiz ? (
              <QuizPanel
                quiz={quiz}
                busy={quizBusy}
                run={quizRun}
                refresh={refreshQuiz}
                onAddQuestion={() => setStep({ k: "pickType" })}
                onOpenQuestion={(id) => setStep({ k: "question", id })}
                onOpenMarking={() => setStep({ k: "marking" })}
              />
            ) : (
              <p className="m-0 mt-3 text-[13px] opacity-50">{tq("loading")}</p>
            )
          ) : assignment ? (
            /* Homework has no video: its body is the workbook and how it is
               finished. The instructions are the Description row above. */
            <AssignmentPanel assignment={assignment} busy={busy} run={run} onChanged={onChanged} />
          ) : (
        <div className="mt-3">
          {/*
            * Grouped by WHAT THE THING IS, not by "media".
            *
            * It used to be one undifferentiated list - a row reading
            * "ATTACHMENT Diogo Cesar - CV.pdf" beside a tiny bin, under a raw
            * checkbox, above two identical text links. Everything on it looked
            * equally important and nothing said which slot was empty.
            *
            * A lesson has one video and any number of things hanging off it, so
            * the panel says that: a video slot that is either filled or
            * obviously empty, then attachments, then captions. Each group only
            * appears when it has something OR when it is the one thing missing.
            */}

          {/* ── The video ─────────────────────────────────────────────── */}
          <div className="cb2-group flex items-center gap-3 py-2.5 pl-3.5 pr-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--mg-ink,#151515)_6%,transparent)] text-[color:color-mix(in_srgb,var(--mg-ink,#151515)_64%,transparent)]">
              <Film size={15} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              {video ? (
                <>
                  <span className="block truncate text-[13.5px] font-medium">{video.originalName}</span>
                  <span className="block text-[12px] text-zinc-500">
                    {durationSeconds !== null ? durationLabel(t, durationSeconds) : t("videoNoDuration")}
                  </span>
                </>
              ) : (
                <>
                  <span className="block text-[12.5px] font-medium text-zinc-500">{t("noVideoYet")}</span>
                  <span className="block text-[11px] text-zinc-400">{t("noVideoHint")}</span>
                </>
              )}
            </span>
            <button
              type="button"
              onClick={() => setVideoPicker(true)}
              disabled={busy}
              /* A secondary on a muted fill: the window's primary action is
                 not "replace the video", so it does not get the dark fill. */
              className="inline-flex h-8 shrink-0 items-center rounded-[var(--button-radius,8px)] px-3 text-[12.5px] font-medium border-none cursor-pointer transition-opacity hover:opacity-85 disabled:opacity-40"
              style={secondaryButtonStyle}
            >
              {busy ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : (video ? t("replaceVideo") : t("addVideo"))}
            </button>
            {video && (
              <button
                type="button"
                onClick={() => run(async () => { await deleteLessonMedia(video.id); await onChanged(); })}
                aria-label={t("removeFile")}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full border-none bg-transparent text-zinc-400 cursor-pointer hover:bg-zinc-100 hover:text-zinc-700"
              >
                <Trash2 size={15} aria-hidden="true" />
              </button>
            )}
          </div>

          {/* ── Attachments ──────────────────────────────────────────── */}
          {attachments.length > 0 && (
            <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0">
              {attachments.map((m) => (
                <MediaRow
                  key={m.id}
                  media={m}
                  icon={<Paperclip size={13} aria-hidden="true" />}
                  onDelete={() => run(async () => { await deleteLessonMedia(m.id); await onChanged(); })}
                />
              ))}
            </ul>
          )}

          {/* ── Captions ─────────────────────────────────────────────── */}
          {captions.length > 0 && (
            <ul className="m-0 mt-1 flex list-none flex-col gap-1 p-0">
              {captions.map((m) => (
                <MediaRow
                  key={m.id}
                  media={m}
                  icon={<Captions size={13} aria-hidden="true" />}
                  meta={m.language ?? undefined}
                  onDelete={() => run(async () => { await deleteLessonMedia(m.id); await onChanged(); })}
                />
              ))}
            </ul>
          )}

          {/*
            * The SAME notice the bulk drop uses, not a second design.
            *
            * These three states had their own inline markup here - a hand-built
            * bar, then two bare <p>s with hex colours - while the drop zone
            * three hundred lines down said the same things in a card. Two
            * vocabularies for one event, on one page.
            */}
          <div className="mt-2.5 flex flex-col gap-2">
            {uploadPercent !== null && (
              <UploadNotice
                tone="busy"
                icon={<Loader2 size={16} strokeWidth={2} className="animate-spin motion-reduce:animate-none" />}
                title={t("noticeUploading", { index: 1, total: 1 })}
                percent={Math.round(uploadPercent)}
                trailing={t("percentOnly", { percent: Math.round(uploadPercent) })}
              />
            )}
            {uploadError && (
              <UploadNotice
                tone="problem"
                icon={<AlertCircle size={16} strokeWidth={1.9} />}
                title={t("noticeFailedTitle", { count: 1 })}
                body={uploadError}
              />
            )}

            {uploadWarning && (
              <UploadNotice
                tone="caution"
                icon={<Gauge size={16} strokeWidth={1.9} />}
                title={t("noticeHeavyTitle", { count: 1 })}
                body={uploadWarning}
              />
            )}
          </div>

          {/*
            * ── What is left of the action strip ──────────────────────
            *
            * It held three buttons: "Add a file", "Add captions" and "Link a
            * video". None of them is here now.
            *
            * LINK A VIDEO was a second way to do what Replace already does.
            * Replace opens a dialog that asks the whole question - a file, or
            * a link - so a separate link button was two routes to one outcome
            * a centimetre apart, the smaller of which looked like it did
            * something else.
            *
            * CAPTIONS moved UP, to a SettingRow beside the notes. It is a
            * thing you set on the lesson, like its description, not a file
            * operation on the video; the hidden input stays here because that
            * is where the other one lives.
            *
            * ADD A FILE is gone at the author's request. KNOWN CONSEQUENCE:
            * nothing in the builder adds an attachment any more. Existing
            * attachments still list above and can still be deleted, and the
            * rows, the upload path and the API are all untouched - so this
            * hides the feature rather than removing it, and restoring the
            * control is restoring one button.
            */}
          <div className="mt-2.5 flex items-center gap-1">
            <input
              ref={captionRef}
              type="file"
              accept=".vtt,text/vtt"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void onCaption(file);
              }}
            />
            {/*
              * Where the video comes from, asked as ONE question.
              *
              * Same dialog the module's "Add a video lesson" card opens - a
              * drop zone, the word "or", and a field for a link - pointed at
              * this lesson rather than at the section, so what comes back
              * replaces this lesson's video instead of making a new lesson.
              *
              * Its copy is overridden: unchanged it is headed "Add a video
              * lesson" and confirms with "Add this lesson", neither of which
              * is what pressing Replace does.
              *
              * Only the first file is taken. The zone accepts a multi-file
              * drop because the module's version makes one lesson per file;
              * here there is one lesson and one video in it, so the rest would
              * have nowhere to go.
              */}
            <AddVideoLessonModal
              open={videoPicker}
              onClose={() => setVideoPicker(false)}
              target={{ lessonId: lesson.id }}
              onFiles={(files) => { if (files[0]) void onFile(files[0], "VIDEO", video?.id ?? null); }}
              onRejected={(names) => setUploadError(names.join(", "))}
              onAdded={async () => {
                /* The link route writes a new row too - "the same row an
                   upload would have" - so the replaced one has to go the same
                   way. `video` is still the OLD one here: nothing has
                   refreshed between the link landing and this callback. */
                if (video) {
                  try { await deleteLessonMedia(video.id); } catch { /* already gone */ }
                }
                await onChanged();
              }}
              title={video ? t("replaceVideo") : t("addVideo")}
              confirmLabel={video ? t("replaceVideo") : t("addVideo")}
            />
          </div>
        </div>
          )}


          {/* Where the free preview ends is NOT set in here. It is a property
              of the course's running order rather than of one lesson - "the
              sample stops after this one" only means anything next to the
              lessons it stops before - so it is set from the row, on the
              outline, where the boundary line it draws is visible. */}

          {/* Position is NOT set here. Reordering is done on the outline, by
              dragging the row, which is where you can see what the new order
              looks like. A pair of Move buttons inside a dialog asked somebody
              to reorder a list they could not see. */}

          {/* Leave on the left, destroy on the right, which is the order every
              footer in the builder now uses. The destructive action is the one
              that should take a deliberate reach; putting it where the thumb
              rests on the way out is how somebody deletes a lesson they meant
              to close. */}
          {/*
            * ── Save and Cancel, but ONLY on a quiz that was just created ──
            *
            * Every field in this sheet commits on its own - a title on blur, a
            * description from its own editor, a file when it finishes
            * uploading - so there is nothing for a Save button to save, and on
            * an existing lesson there is none. The footer is Close and Remove.
            *
            * A quiz created a second ago is the one case where the sheet is a
            * DECISION rather than a visit. It has to exist before it opens -
            * questions are written against a quiz id, so there is no drafting
            * one that has not been created - which means the row is already in
            * the outline behind this sheet. Closing it with nothing in it
            * would leave an empty quiz called "New quiz" in the course,
            * learners would be asked to sit it, and the author would have to
            * work out that the way to undo "Add a quiz" is to delete a row.
            *
            * So Save is the ONLY thing that adds a quiz to the course. Cancel
            * takes it back out, and so do the X and Escape - every way out of
            * this sheet except Save is the same way out. The title is already
            * committed by the time Save runs, because pressing a footer button
            * blurs the field first.
            */}
          {!isNew && (
            <>
                {modules && modules.length > 1 && (
                  /*
                    * The shared Select, not a native <select>: the OS popup
                    * ignores the wizard's look and on a phone opens a system
                    * wheel over the sheet it belongs to. Its list is portalled
                    * above the sheet's layer, so the footer cannot clip it.
                    */
                  <div className="cb2-group mt-3 flex min-w-0 items-center gap-3 py-2 pl-3.5 pr-2 text-[14px]" style={{ color: "var(--text-color, #18181b)" }}>
                    <label htmlFor={`move-to-module-${lesson.id}`} className="min-w-0 flex-1">{t("moveToModule")}</label>
                    <Select
                      id={`move-to-module-${lesson.id}`}
                      variant="wizard"
                      align="start"
                      value={sectionId}
                      disabled={busy}
                      ariaLabel={t("moveToModule")}
                      options={modules.map((m) => ({ value: m.id, label: m.title }))}
                      onChange={(value) => {
                        const target = modules.find((m) => m.id === value);
                        if (!target || target.id === sectionId) return;
                        void run(async () => {
                          await moveLesson(lesson.id, target.id, [...target.lessonIds, lesson.id]);
                          setOpen(false);
                          await onChanged();
                        });
                      }}
                      className="min-w-0 max-w-[14rem]"
                      testId="move-to-module"
                    />
                  </div>
                )}
            </>
          )}
          <ModalFooter>
            {isNew ? (
              <>
                <ModalButton
                  disabled={busy}
                  onClick={discardNewQuiz}
                >
                  {t("cancelNewQuiz")}
                </ModalButton>
                <ModalButton
                  tone="primary"
                  disabled={busy}
                  onClick={() => { onSettled?.(); setOpen(false); }}
                >
                  {t("saveNewQuiz")}
                </ModalButton>
              </>
            ) : (
              <>
                {/* Every footer button sits on the right. Remove is a muted
                    fill with red words, Close is last where the hand rests;
                    the red-filled button only appears in the confirm that
                    follows, so a resting thumb never lands on a delete. */}
                <ModalButton
                  tone="dangerMuted"
                  disabled={busy}
                  icon={<Trash2 size={14} aria-hidden="true" />}
                  onClick={askDelete}
                >
                  {lesson.quizId ? t("removeQuiz") : assignment ? t("removeAssignment") : t("removeLesson")}
                </ModalButton>
                <ModalButton onClick={() => setOpen(false)}>{t("close")}</ModalButton>
              </>
            )}
          </ModalFooter>
          </>
          )}
        </BuilderModal>
      )}

      {confirmDelete && (
        <ConfirmModal
          title={lesson.quizId ? t("removeQuizConfirmTitle") : assignment ? t("removeAssignmentConfirmTitle") : t("removeLessonConfirmTitle")}
          body={lesson.quizId
            ? t("removeQuizConfirmBody", { title: lesson.title })
            : assignment
              ? t("removeAssignmentConfirmBody", { title: lesson.title })
              : t("removeLessonConfirmBody", { title: lesson.title })}
          confirmLabel={lesson.quizId ? t("removeQuiz") : assignment ? t("removeAssignment") : t("removeLesson")}
          cancelLabel={t("cancelDescription")}
          busy={busy}
          /* No, so put back whatever raising this took away. */
          onClose={() => {
            setConfirmDelete(false);
            if (reopenAfterConfirm) setOpen(true);
            setReopenAfterConfirm(false);
          }}
          onConfirm={() => run(async () => {
            setConfirmDelete(false);
            // Yes: the sheet stays shut, because the thing it was editing is
            // about to stop existing.
            setReopenAfterConfirm(false);
            setOpen(false);
            await deleteLesson(lesson.id);
            await onChanged();
          })}
        />
      )}
    </li>
  );
}

/**
 * Where the free preview ends, drawn across the outline.
 *
 * The same line appears in the public syllabus and in the player's rail, so an
 * author, a visitor and a learner are all looking at one idea: above it is
 * what anybody can watch, below it is what the course is.
 */
/**
 * The free preview, said out loud, above the list it applies to.
 *
 * ── Why a panel and not just the row control ───────────────────────────────
 *
 * The whole feature used to be a 26px eye on a lesson row, next to a delete.
 * Nothing on the page said the words "free preview" until after you had
 * pressed it, so the commonest outcome was a course published with nothing
 * open at all - which is the one setting that decides whether anybody can
 * judge the course before paying for it.
 *
 * So it gets a named panel with two states, and the unset one leads with what
 * it costs you to leave it alone.
 *
 * ── The shortcuts are the point ────────────────────────────────────────────
 *
 * "The first lesson" and "the first module" are what almost every course
 * wants, and both used to require finding the right row and reading an icon.
 * They are one press here, and pressing either draws the line, which is the
 * confirmation.
 *
 * ── Not gated on price, and that is not an oversight ───────────────────────
 *
 * A course is a product and a product has tiers, so "free" is a property of a
 * TIER, not of the course - a course can offer a free tier and a paid one at
 * once. And what locks a lesson is ENTITLEMENT, not price: `CourseLesson.locked`
 * is computed per viewer from whether they have acquired the course at all.
 * Somebody who has acquired nothing sees the preview and nothing else, however
 * the tiers are priced. So there is no "this course is free, skip this"
 * case to draw - the preview is the only lever there is for what a
 * non-acquirer can see, and a free TIER gives away the whole course rather
 * than part of it.
 */
function PreviewPanel({
  previews,
  seconds,
  lastFreeTitle,
  hasLessons,
  busy,
  onFirstLesson,
  onFirstSection,
  onRemove,
  footer,
}: {
  previews: number;
  /** The free part's length in SECONDS - formatted here, not by the caller. */
  seconds: number;
  lastFreeTitle: string | null;
  hasLessons: boolean;
  busy: boolean;
  onFirstLesson: () => void;
  onFirstSection: () => void;
  onRemove: () => void;
  /** The syllabus visibility row (T-524): the same question, "what can a visitor see before buying". */
  footer?: React.ReactNode;
}) {
  const t = useTranslations("learning.builder");
  const set = previews > 0;

  return (
    /*
     * A white v2 card whatever the state. Only the tilted tile changes: green
     * with an eye while there is a preview, neutral with a lock while there is
     * none, so "not set" does not read as an error or as an achievement.
     */
    <div className="cb2-card cb2-panel">
      <div className="flex items-center gap-3">
        <span
          className={`cb2-bub cb2-tilt ${set ? "cb2-tone-free" : "cb2-tone-muted"}`}
          aria-hidden="true"
        >
          {set ? <Eye size={18} strokeWidth={1.9} /> : <Lock size={18} strokeWidth={1.9} />}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <b className="text-[15px] font-bold">{t("previewPanelTitle")}</b>
          <span className="text-[12.5px] tabular-nums text-zinc-500">
            {set ? t("previewPanelCount", { lessons: previews, runtime: durationLabel(t, seconds) }) : t("previewPanelNotSet")}
          </span>
        </span>
      </div>

      {/*
        * Three sentences, because there are three situations and the wrong one
        * is worse than none. With a boundary: where it is. With lessons and no
        * boundary: what leaving it costs. With NO lessons - the state this step
        * opens in, and the one where the whole feature used to be invisible -
        * the sentence is about what to do next, because "nobody can watch
        * anything before buying" is not yet true of anything.
        */}
      <p className="m-0 mt-2.5 text-[13.5px] leading-normal text-zinc-600">
        {set && lastFreeTitle
          ? t("previewPanelSetBody", { title: lastFreeTitle })
          : hasLessons
            ? t("previewPanelUnsetBody")
            : t("previewEmptyHint")}
      </p>

      {/*
        * Nothing to offer until there is something to open. A course with no
        * lessons gets the sentence and no buttons, rather than two controls
        * that would both do nothing - the drop zone below says the same thing
        * in the place where it can be acted on.
        */}
      {hasLessons && (
        <div className={`flex flex-wrap gap-2 ${set ? "mt-1.5" : "mt-3"}`}>
          {set ? (
            <button
              type="button"
              onClick={onRemove}
              disabled={busy}
              /* A ghost button, pulled left by its own padding so its words
                 line up with the sentence above, as drawn. */
              className="cb2-gbtn -ml-3.5"
            >
              {t("removePreview")}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onFirstLesson}
                disabled={busy}
                className="h-11 rounded-[10px] border-none px-4 text-[14px] font-semibold cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-40"
                /* The community's brand, which is the one accent this page is
                   entitled to spend, rather than a green of our own. */
                style={{ background: "var(--primary-btn-bg, var(--brand-color))", color: "var(--primary-btn-text, var(--brand-contrast, #fff))" }}
              >
                {t("previewFirstLesson")}
              </button>
              <button
                type="button"
                onClick={onFirstSection}
                disabled={busy}
                className="h-11 rounded-[10px] border-none px-4 text-[14px] font-semibold cursor-pointer transition-opacity hover:opacity-80 disabled:opacity-40"
                style={{ background: "var(--mg-well-flat,#f4f4f5)", color: "var(--mg-ink2,#3f3f46)" }}
              >
                {t("previewFirstSection")}
              </button>
            </>
          )}
        </div>
      )}
      {footer && (
        /* A hairline, not a second card: both rows answer what a visitor sees before buying. */
        <div className="mt-3.5 border-t pt-2.5" style={{ borderColor: "rgba(128,128,128,0.18)" }}>
          {footer}
        </div>
      )}
    </div>
  );
}

/**
 * Who can read the syllabus (T-524), as one quiet row: an eye, what the switch
 * means right now, and the switch.
 *
 * On (the default) every visitor reads module and lesson titles, as courses
 * always have. Off, someone the lessons do not unlock for sees only the counts
 * and the free previews; the server withholds the rest, so the hint names
 * exactly what they WILL see rather than describing a blur.
 *
 * A switch rather than two option cards: it is one yes/no fact about the
 * course, and it should sit quietly beside the free preview it relates to.
 */
export function SyllabusVisibilityRow({
  isPublic,
  modules,
  lessons,
  runtime,
  busy,
  onChange,
}: {
  isPublic: boolean;
  modules: number;
  lessons: number;
  /** Already formatted, e.g. "25h 42m". */
  runtime: string;
  busy: boolean;
  onChange: (next: boolean) => void;
}) {
  const t = useTranslations("learning.builder");
  const hint = isPublic
    ? t("syllabusVisibilityOn")
    : lessons > 0
      ? t("syllabusVisibilityOff", { modules, lessons, runtime })
      : t("syllabusVisibilityOffEmpty");
  return (
    <div className="flex min-h-11 items-center gap-3">
      <span
        className="flex h-8 w-8 flex-none items-center justify-center rounded-full"
        style={{ background: "rgba(128,128,128,0.12)" }}
        aria-hidden="true"
      >
        <Eye size={16} strokeWidth={1.8} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <b className="text-[14px] font-semibold">{t("syllabusVisibilityTitle")}</b>
        <span className="text-[12.5px] leading-snug text-zinc-500">{hint}</span>
      </span>
      {/* 44px of tap area around a 40x24 track. */}
      <button
        type="button"
        role="switch"
        aria-checked={isPublic}
        aria-label={t("syllabusVisibilityTitle")}
        disabled={busy}
        onClick={() => onChange(!isPublic)}
        className="flex h-11 w-11 flex-none cursor-pointer items-center justify-center border-none bg-transparent p-0 disabled:opacity-40"
      >
        {/* Drawn as an SVG, not spans: the app's themed create form paints
            every `[role="switch"] > span` white (it styles the shadcn thumb),
            which hid a span track in the wizard. An SVG matches no such rule. */}
        <svg width="40" height="24" viewBox="0 0 40 24" aria-hidden="true" data-testid="syllabus-switch-track">
          <rect
            width="40"
            height="24"
            rx="12"
            style={{
              fill: isPublic ? "var(--primary-btn-bg, var(--brand-color))" : "rgba(128,128,128,0.3)",
              transition: "fill 150ms",
            }}
          />
          <circle
            cx="12"
            cy="12"
            r="9"
            fill="#ffffff"
            style={{ transform: `translateX(${isPublic ? 16 : 0}px)`, transition: "transform 150ms" }}
          />
        </svg>
      </button>
    </div>
  );
}

/**
 * Dragging the line that ends the free preview.
 *
 * ── Why this is NOT dnd-kit, which everything else here uses ───────────────
 *
 * The lessons are sortable items, and dnd-kit is the right tool for that: the
 * outline's one DndContext carries a row from any module to any other. The
 * boundary is not an item in any of those lists. It is a POSITION in the
 * course - "after this lesson" - and a sortable is a thing that occupies a
 * slot. Made one, it would sit in a module's list, count as one of its rows,
 * be renumbered with them and be offered as a drop target for lessons, and
 * every one of those would need an exception for the one item that is not a
 * lesson.
 *
 * So it reads the pointer directly and asks the document what row is under it.
 * That is the whole mechanism: `elementFromPoint`, then the nearest ancestor
 * carrying a lesson id.
 *
 * ── It is a preview, not a commit ─────────────────────────────────────────
 *
 * While the pointer is down nothing is written. The line follows, and the rows
 * re-mark themselves free or locked as it passes them, so the thing being
 * decided is visible while it is being decided. The write happens once, on
 * release, and only if the answer changed.
 *
 * ── Dragging is never the only way ────────────────────────────────────────
 *
 * WCAG 2.5.7 asks for a single-pointer alternative to any dragging movement,
 * and a keyboard path does not satisfy it. Two exist and both predate this:
 * every row carries "End the free preview here", and the panel above offers
 * the first lesson and the first module in one press. The arrow keys below are
 * an extra, not the alternative.
 */
function usePreviewDrag({
  orderedIds,
  boundaryId,
  onCommit,
}: {
  /** Every lesson in the course, in the order a learner meets them. */
  orderedIds: string[];
  boundaryId: string | null;
  onCommit: (lastFreeLessonId: string | null) => void;
}) {
  /*
   * `undefined` means no drag in progress, which is NOT the same as `null`.
   * Null is a real destination - dragged above the first lesson, meaning no
   * free preview at all - and a single nullable would collapse "not dragging"
   * into "about to remove it".
   */
  const [dragTo, setDragTo] = useState<string | null | undefined>(undefined);
  const dragging = dragTo !== undefined;
  const effectiveId = dragging ? dragTo : boundaryId;

  /*
   * How far down the course a lesson sits, quizzes included. A quiz can sit
   * INSIDE the free range even though it can never end it, so it has to count
   * when deciding which side of the line a row is on.
   */
  const rank = useCallback(
    (id: string | null) => (id === null ? -1 : orderedIds.indexOf(id)),
    [orderedIds],
  );
  const isFree = useCallback(
    (id: string) => rank(id) <= rank(effectiveId ?? null) && rank(id) !== -1,
    [rank, effectiveId],
  );

  const resolve = useCallback((clientX: number, clientY: number) => {
    const el = document.elementFromPoint(clientX, clientY);
    const row = el?.closest?.("[data-preview-target]") as HTMLElement | null;
    if (!row) return undefined;
    const id = row.dataset.previewTarget;
    if (!id) return undefined;
    /*
     * The top half of the first lesson means "above everything", which is the
     * only way to reach "no free preview" by dragging. Anywhere else, the row
     * you are over is the last free one - the line lands UNDER the row, which
     * is where it is drawn.
     */
    if (id === orderedIds[0]) {
      const box = row.getBoundingClientRect();
      if (clientY < box.top + box.height / 2) return null;
    }
    return id;
  }, [orderedIds]);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    setDragTo(boundaryId);
  }, [boundaryId]);

  /*
   * The move and release listeners go on the WINDOW, not on the handle, and
   * that is not tidiness - the handle cannot keep them.
   *
   * The line is rendered after whichever lesson is currently the boundary, so
   * the moment the drag moves it, React unmounts the button from under one row
   * and mounts a new one under another. Anything bound to that element - its
   * own pointermove, its pointerup, even a pointer capture - goes with it, and
   * the drag ends up with no way to finish: the rows keep following the
   * pointer and the release is never heard. Found by driving a real pointer;
   * jsdom cannot show it, because nothing there moves.
   *
   * A ref carries the live destination so these listeners are bound once per
   * drag rather than re-bound on every frame of it.
   */
  const dragToRef = useRef<string | null | undefined>(undefined);
  dragToRef.current = dragTo;

  const finish = useCallback((commit: boolean) => {
    const current = dragToRef.current;
    dragToRef.current = undefined;
    setDragTo(undefined);
    if (current !== undefined && commit && current !== boundaryId) onCommit(current);
  }, [boundaryId, onCommit]);

  useEffect(() => {
    if (!dragging) return;
    const move = (e: PointerEvent) => {
      const next = resolve(e.clientX, e.clientY);
      // `undefined` means the pointer left the list, which is not a
      // destination - hold the last one rather than snapping to null.
      if (next !== undefined) setDragTo(next);
    };
    const up = () => finish(true);
    const cancel = () => finish(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
  }, [dragging, resolve, finish]);

  /*
   * Escape cancels, which is the other half of "nothing is written until you
   * let go": a drag you did not mean has a way out that is not "put it back
   * where you found it".
   */
  useEffect(() => {
    if (!dragging) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") finish(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dragging, finish]);

  /** Arrow keys step the boundary one lesson, and commit immediately. */
  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const next = rank(boundaryId) + step;
    if (next >= orderedIds.length) return;
    onCommit(next < 0 ? null : orderedIds[next]);
  }, [rank, boundaryId, orderedIds, onCommit]);

  return {
    dragging,
    effectiveId,
    isFree,
    handleProps: { onPointerDown, onKeyDown },
  };
}

function PreviewBoundaryLine({
  dragging,
  handleProps,
}: {
  dragging: boolean;
  handleProps: Record<string, unknown>;
}) {
  const t = useTranslations("learning.builder");
  return (
    <li className="list-none" aria-hidden="false">
      {/* Dashed in the accent, with the label in the accent's dark edge: the
          v2 drawing of a boundary, a line you could cut along. */}
      <div className="flex items-center gap-2.5">
        <span className="cb2-cutline" />
        {/*
          * The label IS the handle. A separate grip beside it would be a
          * second thing to find on a control whose whole job is to be obvious,
          * and the pill is already the only part of this line big enough to
          * grab. `touch-none` is load-bearing: without it the browser claims
          * the gesture for scrolling and the drag never starts on a phone.
          */}
        <button
          type="button"
          {...handleProps}
          aria-label={t("previewDragHandle")}
          title={t("previewDragHandle")}
          /* 44px tall for a thumb, pulled in by negative margins so the line
             itself stays as thin as drawn. */
          className={`cb2-cutlabel -my-2.5 inline-flex h-11 shrink-0 touch-none items-center gap-1.5 rounded-full border-none bg-transparent px-1 text-[12px] font-semibold transition-shadow ${
            dragging ? "cursor-grabbing" : "cursor-grab"
          }`}
        >
          <Eye size={14} strokeWidth={2} aria-hidden="true" />
          {t("previewEndsLine")}
        </button>
        <span className="cb2-cutline" />
      </div>
    </li>
  );
}

/**
 * One module, pickable by its header.
 *
 * ── Why this exists, against the note that used to sit here ────────────────
 *
 * Sections deliberately did NOT drag. The reasoning, which was sound: a
 * section is a whole card — header, description, every lesson in it, footer —
 * so picking one up means picking up a block taller than the viewport. The
 * gesture fights the page's own scroll and there is nowhere on screen to see
 * where it will land.
 *
 * That objection is about the SIZE of the thing being dragged, not about
 * dragging, so the fix is to make it small: while a module is in the air it
 * collapses to its header, and what moves under the cursor is a single row the
 * height of one line. The arrows stay for anyone who prefers them, and for a
 * keyboard, where "one place at a time, always lands where it says" is still
 * the better interaction.
 *
 * Asked for after a course reached fifteen modules, where moving one to the
 * top is fourteen presses.
 */
function SortableSection({
    id,
    dropTarget,
    children,
}: {
    id: string;
    /**
     * A lesson being dragged would land in this module if it were let go now.
     * The card lights up so the destination is visible before the drop, which
     * matters most when the module is long and the row is out of view.
     */
    dropTarget?: boolean;
    /** Rendered with the handle's props, so the grip sits in the header. */
    children: (bag: {
        handleProps: Record<string, unknown>;
        dragging: boolean;
    }) => React.ReactNode;
}) {
    /*
     * The card is also what a LESSON drag lands on when it is aimed at this
     * module rather than at a row in it, which is the only way into a module
     * with no rows. The tag is how the shared context tells the two apart.
     */
    const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
        id,
        data: { type: "section" },
    });

    return (
        <div
            ref={setNodeRef}
            /* `group/section` is also how the tests find a module's card. */
            className={`group/section cb2-module ${dropTarget ? "cb2-module--target" : ""}`}
            style={{
                transform: CSS.Transform.toString(transform),
                transition,
                /* Above its siblings while it moves, or the card it passes over
                   is drawn on top of it and the drag looks like it stopped. */
                zIndex: isDragging ? 30 : undefined,
                position: "relative",
                boxShadow: isDragging ? "0 12px 32px -12px rgba(60,40,30,0.45)" : undefined,
            }}
        >
            {children({ handleProps: { ...attributes, ...listeners }, dragging: isDragging })}
        </div>
    );
}

function MoveButtons({
  index,
  count,
  onMove,
}: {
  index: number;
  count: number;
  onMove: (to: number) => void;
}) {
  const t = useTranslations("learning.builder");
  /*
   * A filled 26px tile each, not a bare 14px glyph.
   *
   * These were two hairline chevrons at 50% opacity on a grey card, so the one
   * pair of controls that does the thing this page exists for - putting the
   * lessons in the right order - was the faintest thing on it, and on a touch
   * screen the target was half what a thumb needs. The muted fill is the same
   * one every secondary control in the app wears, so they read as buttons
   * without competing with the lesson titles.
   */
  /*
   * v2: a 32px grey tile inside a 44px-tall button, so the target is a thumb's
   * height while the tile stays as small as drawn. A move that cannot happen
   * (up on the first module) loses its fill rather than greying out a filled
   * tile, which reads as "nothing here" instead of "broken".
   */
  return (
    <>
      <button
        type="button"
        onClick={() => onMove(index - 1)}
        disabled={index === 0}
        aria-label={t("moveUp")}
        className="cb2-move"
      >
        <span><ChevronUp size={15} strokeWidth={2.2} aria-hidden="true" /></span>
      </button>
      <button
        type="button"
        onClick={() => onMove(index + 1)}
        disabled={index === count - 1}
        aria-label={t("moveDown")}
        className="cb2-move"
      >
        <span><ChevronDown size={15} strokeWidth={2.2} aria-hidden="true" /></span>
      </button>
    </>
  );
}

export function CourseBuilder({
  productId,
  communityTag,
  initialSections,
  onPlayableChange,
}: {
  productId: string;
  communityTag: string;
  initialSections: CourseSection[];
  /**
   * Fires with whether this course has anything to WATCH yet.
   *
   * The wizard gates its Next on it, and the builder is the only thing that
   * knows: it re-reads the whole syllabus after every write, so the wizard
   * would otherwise have to poll the same endpoint to learn what the builder
   * already has in state.
   */
  onPlayableChange?: (hasPlayableLesson: boolean) => void;
}) {
  const t = useTranslations("learning.builder");
  const [sections, setSections] = useState(initialSections);
  const { busy, error: ownError, run } = useBusy();
  /*
   * A failure from a DESCENDANT -- a lesson row, or the quiz hook inside one.
   * They each have their own useBusy and their own local `error`, but a row's
   * detail area is collapsed most of the time, so reporting there would hide
   * the notice exactly when the author needs it. See WriteFailureProvider.
   */
  const [descendantError, setDescendantError] = useState<string | null>(null);
  const saveError = ownError ?? descendantError;

  /*
   * One re-read for the whole page after any write. Deliberately not a
   * per-branch refresh: the server owns `order` across every sibling, so a
   * write that moves one lesson changes numbers on lessons the caller never
   * touched.
   */
  const refresh = useCallback(async () => {
    // A re-read only follows a write that landed, so any earlier failure on
    // screen is now stale and contradicts what the author is looking at.
    setDescendantError(null);
    setSections(await getCourseContentClient(communityTag, productId));
  }, [communityTag, productId]);

  /**
   * Have we heard from the server yet?
   *
   * ── Why an empty list is not enough to act on ─────────────────────────────
   *
   * `sections` starts empty for every mount, including a draft that already
   * has six modules in it: the wizard seeds it that way on purpose and lets
   * the first read converge. So "sections.length === 0" answers TWO different
   * questions at once - "this course has no modules" and "we have not asked
   * yet" - and the empty state cannot tell them apart.
   *
   * That conflation shipped as a real bug. Reopening a draft showed the
   * "first module" placeholder over a course that already had one, and the
   * placeholder's controls all begin by WRITING a module (materialiseFirstSection).
   * Pressing "Add a quiz" on what looked like module 1 therefore created a
   * module 2 and put the quiz in that, leaving the author with an empty module
   * they never asked for and a quiz somewhere they did not put it.
   *
   * Gating on this instead means an unanswered read renders nothing rather
   * than rendering a lie somebody can click.
   */
  const [loaded, setLoaded] = useState(false);
  /*
   * Who can read the syllabus (T-524). Null until the server answers, and it
   * stays null if that read fails: no switch is better than one showing a
   * guess, because flipping a guessed "on" could hide a syllabus by mistake.
   */
  const [syllabusPublic, setSyllabusPublicState] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    getSyllabusVisibility(productId)
      .then((r) => { if (alive) setSyllabusPublicState(r.syllabusPublic); })
      .catch(() => { /* fail soft: the row stays hidden, see above */ });
    return () => { alive = false; };
  }, [productId]);
  const [loadError, setLoadError] = useState(false);
  /**
   * A 404 here means something specific and nameable: the community cannot
   * read this course's syllabus at all (most often, Learning is not rolled
   * out there yet — see resolveLearningCommunity on the backend). That is a
   * different message than "the request failed, try again" — retrying a 404
   * forever does nothing, and the vague version left someone staring at a
   * generic error for a quite ordinary case: an admin opening /learning/new
   * for a community that was never onboarded onto Learning.
   */
  const [loadErrorIsUnavailable, setLoadErrorIsUnavailable] = useState(false);

  /**
   * The first read, on mount.
   *
   * This did not exist: the builder only ever re-read AFTER a write, so a
   * resumed draft stayed blank until the author changed something - and the
   * first thing they changed was usually the phantom module above. The wizard
   * mounts this with `initialSections={[]}` and a comment promising exactly
   * this fetch, which is the half that was missing.
   */
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const fetched = await getCourseContentClient(communityTag, productId);
        if (alive) { setSections(fetched); setLoaded(true); }
      } catch (err) {
        /*
         * Deliberately NOT `setLoaded(true)` in a finally. A failed read knows
         * nothing about what the course holds, and the empty state is the one
         * branch here whose buttons create rows. Better a page that says it
         * could not load than one that invites somebody to rebuild an outline
         * that is already there.
         */
        if (alive) {
          setLoadError(true);
          setLoadErrorIsUnavailable(err instanceof ApiError && err.status === 404);
        }
      }
    })();
    return () => { alive = false; };
  }, [communityTag, productId]);

  const bulk = useBulkUpload(refresh);

  /*
   * The quiz "Add a quiz" just made, which has not been kept or cancelled yet.
   *
   * It has to be created before its sheet can open - questions are written
   * against a quiz id - so the row exists while the author is still deciding
   * whether to have it. This id is what tells that row to open itself and to
   * offer Save and Cancel instead of Close and Remove; see LessonRow's footer.
   */
  const [newQuizLessonId, setNewQuizLessonId] = useState<string | null>(null);

  /**
   * Create the lesson that carries a quiz, its quiz, and open it.
   *
   * Takes a RESOLVER rather than a section id so the empty-state card - which
   * has to write module 1 before it has anywhere to put a quiz - runs inside
   * the same `run`, and the page is busy for the whole of it rather than
   * flickering back to idle between the two writes.
   */
  const addQuiz = useCallback(
    (resolveSectionId: () => Promise<string>) => run(async () => {
      const sectionId = await resolveSectionId();
      const created = await createLesson(sectionId, { title: t("newQuiz") });
      await createQuiz(created.id, {});
      await refresh();
      setNewQuizLessonId(created.id);
    }),
    [run, refresh, t],
  );

  /**
   * The same, for homework (T-520). It shares `newQuizLessonId` because the
   * row's "just created" behaviour is identical: it opens itself, and only
   * Save keeps it.
   */
  const addAssignment = useCallback(
    (resolveSectionId: () => Promise<string>) => run(async () => {
      const sectionId = await resolveSectionId();
      const created = await createLesson(sectionId, { title: t("newAssignment") });
      await createAssignment(created.id, {});
      await refresh();
      setNewQuizLessonId(created.id);
    }),
    [run, refresh, t],
  );

  /*
   * ── What counts as a syllabus ──────────────────────────────────────────
   *
   * One lesson with a video in it. Not "a section exists", not "a quiz
   * exists".
   *
   * A quiz tests what the lessons taught, so a course that is ONLY a quiz
   * tests nothing it delivered - somebody who buys a course and receives a
   * quiz has been mis-sold, and that is a refund rather than an edge case. A
   * lesson with no video is not a lesson either: a lesson IS a video, and an
   * empty one is a placeholder the author still has to come back to.
   *
   * So the rule a seller can act on is one sentence: a course needs something
   * to watch.
   */
  const hasPlayableLesson = useMemo(
    () => sections.some((section) =>
      section.lessons.some((lesson) =>
        !lesson.quizId && lesson.media.some((m) => m.kind === "VIDEO"),
      ),
    ),
    [sections],
  );

  useEffect(() => {
    onPlayableChange?.(hasPlayableLesson);
  }, [hasPlayableLesson, onPlayableChange]);

  /*
   * The last free lesson in the whole course, in the order a learner meets
   * them. Computed here rather than per section, because the boundary is one
   * fact about the COURSE - it can fall in the middle of section two, and
   * section three then has nothing free in it at all.
   */
  const lastFreeLessonId = useMemo(() => {
    let last: string | null = null;
    for (const section of sections) {
      for (const lesson of section.lessons) {
        if (!lesson.isPreview) return last;
        last = lesson.id;
      }
    }
    return last;
  }, [sections]);

  /*
   * What the panel needs to offer its two shortcuts, in the order a learner
   * meets things. Quizzes are skipped for both: a quiz cannot END the preview,
   * so "the first lesson" and "the last lesson of module one" have to mean the
   * first and last WATCHABLE things, or pressing either would move the
   * boundary somewhere the server will not put it.
   */
  const previewTargets = useMemo(() => {
    let firstLessonId: string | null = null;
    let firstSectionLastLessonId: string | null = null;
    let lastFreeTitle: string | null = null;
    for (const [index, section] of sections.entries()) {
      for (const lesson of section.lessons) {
        if (lesson.id === lastFreeLessonId) lastFreeTitle = lesson.title;
        if (lesson.quizId) continue;
        if (!firstLessonId) firstLessonId = lesson.id;
        if (index === 0) firstSectionLastLessonId = lesson.id;
      }
    }
    return { firstLessonId, firstSectionLastLessonId, lastFreeTitle };
  }, [sections, lastFreeLessonId]);

  /*
   * Every lesson in the course, flat, in the order a learner meets them.
   * Quizzes included: one can sit inside the free range, so it counts when
   * deciding which side of the line a row falls on, even though it can never
   * be the row the line sits under.
   */
  const orderedLessonIds = useMemo(
    () => sections.flatMap((section) => section.lessons.map((l) => l.id)),
    [sections],
  );


  /** Files somebody dropped that were not videos, named so they can be moved. */
  const [rejected, setRejected] = useState<string[]>([]);

  /* Flips at once and saves; a refused save flips back and shows the usual banner. */
  const changeSyllabusVisibility = async (next: boolean) => {
    const before = syllabusPublic;
    setSyllabusPublicState(next);
    const ok = await run(async () => { await setSyllabusVisibility(productId, next); });
    if (!ok) setSyllabusPublicState(before);
  };

  const applyBoundary = (lastFreeId: string | null) => run(async () => {
    await setPreviewBoundary(productId, lastFreeId);
    await refresh();
  });

  const previewDrag = usePreviewDrag({
    orderedIds: orderedLessonIds,
    boundaryId: lastFreeLessonId,
    onCommit: applyBoundary,
  });

  /*
   * What the author is actually watching while they build.
   *
   * Lesson count and runtime, because "is this a real course yet" is the
   * question a half-built syllabus raises and neither number is readable off a
   * list of rows. Preview count because a course with none is asking to be
   * bought sight unseen, which is the thing `isPreview` exists to prevent and
   * nothing else on this page would mention.
   *
   * Runtime only counts media that reported a duration. A video whose duration
   * the uploader did not send contributes nothing rather than a zero that reads
   * as an empty lesson.
   */
  const summary = useMemo(() => {
    let lessons = 0;
    let seconds = 0;
    let previews = 0;
    /*
     * The free part's runtime, counted separately from the course's.
     *
     * The panel reads "2 lessons · 20 min", and a reader takes both halves as
     * describing the same thing. Handed the whole course's runtime it would
     * promise twenty free minutes of an eleven-minute preview - a number that
     * is wrong in the direction that gets noticed only by the buyer.
     */
    let previewSeconds = 0;
    let quizzes = 0;
    for (const section of sections) {
      for (const lesson of section.lessons) {
        /*
         * A quiz is counted as a quiz, not as a lesson. "12 lessons" that
         * turns out to include four quizzes overstates the watching and
         * understates what the course actually asks of somebody.
         */
        if (lesson.quizId) { quizzes++; continue; }
        lessons++;
        if (lesson.isPreview) previews++;
        for (const m of lesson.media) {
          seconds += m.durationSeconds ?? 0;
          if (lesson.isPreview) previewSeconds += m.durationSeconds ?? 0;
        }
      }
    }
    /*
     * SECONDS out, not minutes.
     *
     * This used to round here - `Math.round(seconds / 60)` - which threw the
     * only information a short course has away before anything could format
     * it: a course of one ten-second clip reported "0 min" in its Runtime stat
     * and "0 min" in its free-preview panel. Same rounding, same place, as the
     * lesson row's "0 min". Rounding is the formatter's job and `durationLabel`
     * does it at the right scale.
     */
    return {
      lessons,
      seconds,
      previews,
      previewSeconds,
      quizzes,
    };
  }, [sections]);

  /* Rendered inside the Free preview card, or alone while the course is empty. */
  const visibilityRow = syllabusPublic === null ? null : (
    <SyllabusVisibilityRow
      isPublic={syllabusPublic}
      modules={sections.length}
      lessons={summary.lessons}
      runtime={durationLabel(t, summary.seconds)}
      busy={busy}
      onChange={changeSyllabusVisibility}
    />
  );

  /**
   * Drop onto the empty state, with nowhere to put the lessons yet.
   *
   * Creates the section first, then fills it. Named from the copy rather than
   * left untitled: a section called "" renders as a blank heading above real
   * lessons, which looks like the page failed rather than like a default.
   */
  const dropIntoNewSection = (files: File[]) => run(async () => {
    const section = await createSection(productId, { title: t("newSection") });
    await refresh();
    await bulk.upload(section.id, files);
  });

  /**
   * Turn the placeholder first section into a real one.
   *
   * Called by whichever of its controls the author touches first, and only
   * then. The step used to open on a bare drop zone, so the structure it was
   * asking somebody to build - a course holds sections, a section holds
   * lessons - appeared only AFTER the first drop, which had silently created
   * a section nothing on screen had mentioned. Meanwhile "Add section" sat
   * underneath reading like a step you were skipping.
   *
   * Showing a first section instead makes the model visible from the first
   * second. Not WRITING it until it is used is the other half: a course
   * somebody opens and abandons should not leave an empty section behind, and
   * a draft is a real products row, so a phantom child row is a real one too.
   */
  /**
   * The section whose delete is waiting on an answer, by id.
   *
   * Held by ID rather than as a boolean per card: one dialog for the whole
   * list, so six sections do not mount six confirmations that are each closed
   * 99.9% of the time.
   */
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  /*
   * An 8px threshold before a press becomes a drag, so a tap that wanders a
   * pixel still opens the lesson. TouchSensor gets a 200ms hold instead: on a
   * phone the same gesture that starts a drag also scrolls the page, and
   * distance alone cannot tell them apart - time can.
   */
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: outlineKeyboardCoordinates }),
  );

  /**
   * A module dropped somewhere else in the outline.
   *
   * Writes through the same `reorderSections` the chevrons use, so the two
   * gestures cannot drift into two different orders — and so the server
   * sees one operation it already understands.
   */
  const onSectionDragEnd = (e: DragEndEvent) => {
      const { active, over } = e;
      if (!over || active.id === over.id) return;
      const from = sections.findIndex((s) => s.id === active.id);
      const to = sections.findIndex((s) => s.id === over.id);
      if (from < 0 || to < 0) return;
      void run(async () => {
          await reorderSections(productId, move(sections, from, to).map((s) => s.id));
          await refresh();
      });
  };

  /*
   * ── OUTLINE_DRAG: one context, any module ─────────────────────────────────
   *
   * Every module used to own a DndContext over its own rows, so a lesson could
   * only be dropped among its siblings and reorganising a course meant opening
   * each lesson and picking a module from a list, one at a time. Now the whole
   * outline is ONE context: modules are sortable by their grip, and each
   * module's rows are a sortable list a row can leave for any other module,
   * including one with nothing in it yet.
   *
   * While a lesson is in the air, `layout` is the outline as it will be if it
   * is dropped now - which module holds which rows - and the cards render from
   * it, so the row visibly sits in its new module and the counts in the
   * headers follow it. Nothing is written until the drop, and then exactly one
   * write: a reorder when it stayed in its module (the chevrons' own call), a
   * move when it left. The layout is held until the re-read lands, so the row
   * does not jump back to where it came from for the length of a round trip,
   * and dropped if the write fails, so a refused move is not left on screen
   * looking saved.
   */
  const [layout, setLayout] = useState<OutlineLayout | null>(null);
  /*
   * The lesson in the air, for the drag FEEDBACK only: the lifted row, the
   * module it would land in, the hint on a module it has emptied. Kept apart
   * from `layout`, which outlives the drag while its write is in flight, so
   * the feedback ends the moment the row is let go rather than a round trip
   * later.
   */
  const [liftedLessonId, setLiftedLessonId] = useState<string | null>(null);
  const layoutAtStart = useRef<OutlineLayout | null>(null);
  const pendingLessonWrites = useRef(0);
  const lastOverId = useRef<UniqueIdentifier | null>(null);
  /*
   * Set for one frame after a row changes module. Moving it reflows both
   * cards, and in that frame the pointer can be over the card it just left -
   * which would move it straight back, and back again, for as long as the
   * pointer stays near the border.
   */
  const justChangedModule = useRef(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => { justChangedModule.current = false; });
    return () => cancelAnimationFrame(frame);
  }, [layout]);

  const lessonById = useMemo(
    () => new Map(sections.flatMap((s) => s.lessons.map((l) => [l.id, l] as const))),
    [sections],
  );
  /** The modules as they are drawn: the server's, or mid-drag, the layout's. */
  const outline = useMemo(() => {
    if (!layout) return sections;
    return sections.map((s) => {
      const ids = layout[s.id];
      if (!ids) return s;
      return { ...s, lessons: ids.map((id) => lessonById.get(id)).filter((l): l is CourseLesson => !!l) };
    });
  }, [sections, layout, lessonById]);

  /** The module the lifted row would land in if it were let go now. */
  const dropTargetModuleId = liftedLessonId && layout ? moduleOf(layout, liftedLessonId) : null;

  /*
   * What a drag may land on, by what it is carrying.
   *
   * A module lands among modules, as it always did. A lesson first finds the
   * MODULE it is over - the pointer when there is one, the row's own box under
   * the keyboard, which has no pointer - and then the nearest row inside it.
   * Asking for the module first is what makes an empty one reachable: it has
   * no rows to be nearest to, so the card itself is the answer and the row
   * goes into it.
   */
  const collisionDetection: CollisionDetection = (args) => {
    const ofType = (type: string) => args.droppableContainers.filter((c) => c.data.current?.type === type);
    if (args.active.data.current?.type !== "lesson") {
      return closestCenter({ ...args, droppableContainers: ofType("section") });
    }
    if (justChangedModule.current && lastOverId.current != null) return [{ id: lastOverId.current }];
    const modules = ofType("section");
    const underPointer = pointerWithin({ ...args, droppableContainers: modules });
    let overId = getFirstCollision(
      underPointer.length > 0 ? underPointer : rectIntersection({ ...args, droppableContainers: modules }),
      "id",
    );
    if (overId == null) return lastOverId.current != null ? [{ id: lastOverId.current }] : [];
    const rows = layout?.[String(overId)] ?? [];
    if (rows.length > 0) {
      const nearest = closestCenter({
        ...args,
        droppableContainers: ofType("lesson").filter((c) => rows.includes(String(c.id))),
      });
      overId = getFirstCollision(nearest, "id") ?? overId;
    }
    lastOverId.current = overId;
    return [{ id: overId }];
  };

  const onOutlineDragStart = ({ active }: DragStartEvent) => {
    lastOverId.current = null;
    if (active.data.current?.type !== "lesson") return;
    setLiftedLessonId(String(active.id));
    const start = layout ?? layoutOf(sections);
    layoutAtStart.current = start;
    setLayout(start);
  };

  /** The row crossed into another module: put it there, where it is aimed. */
  const onOutlineDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !layout || active.data.current?.type !== "lesson") return;
    const lessonId = String(active.id);
    const from = moduleOf(layout, lessonId);
    const to = moduleOf(layout, String(over.id));
    if (!from || !to || from === to) return;
    const overRow = String(over.id) === to ? null : String(over.id);
    const dragged = active.rect.current.translated;
    // Below the middle of the row it is over means after it, the same rule a
    // sortable list uses within one module.
    const after = !!dragged && dragged.top + dragged.height / 2 > over.rect.top + over.rect.height / 2;
    justChangedModule.current = true;
    setLayout(moveIntoModule(layout, lessonId, to, overRow, after));
  };

  /** Back to how it was before the drag, or before any write still in flight. */
  const abandonLessonDrag = () => {
    setLiftedLessonId(null);
    const start = layoutAtStart.current;
    layoutAtStart.current = null;
    setLayout(pendingLessonWrites.current > 0 ? start : null);
  };

  const onOutlineDragEnd = (event: DragEndEvent) => {
    if (event.active.data.current?.type !== "lesson") {
      onSectionDragEnd(event);
      return;
    }
    const before = layoutAtStart.current;
    const { active, over } = event;
    if (!over || !layout || !before) {
      abandonLessonDrag();
      return;
    }
    const lessonId = String(active.id);
    const overId = String(over.id);
    /*
     * Within its (possibly new) module, the row lands where the list showed
     * it: the sortable strategy draws it in the slot of the row it is over,
     * so that slot is the answer. A module id here means it was aimed at the
     * card, and onDragOver already put it in.
     */
    const final = overId in layout ? layout : reorderInModule(layout, lessonId, overId);
    const write = planLessonDrop(before, final, lessonId);
    if (!write) {
      abandonLessonDrag();
      return;
    }
    setLiftedLessonId(null);
    layoutAtStart.current = null;
    setLayout(final);
    pendingLessonWrites.current += 1;
    void run(async () => {
      if (write.kind === "move") await moveLesson(write.lessonId, write.sectionId, write.lessonIds);
      else await reorderLessons(write.sectionId, write.lessonIds);
      await refresh();
    }).finally(() => {
      pendingLessonWrites.current -= 1;
      if (pendingLessonWrites.current === 0) setLayout(null);
    });
  };

  const materialiseFirstSection = async (title?: string) => {
    const section = await createSection(productId, { title: title?.trim() || t("newSection") });
    await refresh();
    return section.id;
  };

  return (
    <WriteFailureProvider onFailure={setDescendantError}>
    <div className="flex flex-col gap-4">
      {/* The v2 look's own sheet. See CB2_CSS for why it is a stylesheet and
          not Tailwind classes. */}
      <style>{CB2_CSS}</style>
      {/*
        * A failed write, said out loud (T-101).
        *
        * Every write on this level -- add a module, rename one, reorder, delete
        * -- used to fail silently: useBusy had no catch, so the spinner stopped
        * and the outline looked saved while the server had nothing. It sits at
        * the TOP of the builder rather than beside whichever control was
        * pressed, because by the time it renders the author has usually moved
        * on, and because one notice is easier to trust than four.
        *
        * aria-live, since nothing was pressed to make it appear from the
        * screen-reader's point of view: the press was the save that then came
        * back empty.
        */}
      {saveError && (
        <div aria-live="assertive">
          <UploadNotice
            tone="problem"
            icon={<AlertCircle size={16} strokeWidth={1.9} />}
            title={t("saveFailedTitle")}
            body={saveError}
          />
        </div>
      )}

      {/* A live region: the bulk upload's progress is the one thing on this
          page that changes without anybody pressing anything. */}
      <div aria-live="polite" className="sr-only">
        {bulk.progress
          ? t("bulkProgress", {
              index: bulk.progress.index,
              total: bulk.progress.total,
              name: bulk.progress.fileName,
            percent: Math.round(bulk.progress.percent ?? 0),
            })
          : ""}
      </div>

      {/* Nothing to say yet, and nothing to press. A skeleton in the shape of a
          module card, so the step does not jump from blank to a full outline -
          and, more to the point, so there is no button here to create a module
          the course may already have. */}
      {!loaded && !loadError && (
        <div
          aria-hidden="true"
          className="h-[168px] rounded-2xl bg-zinc-50 animate-pulse motion-reduce:animate-none"
        />
      )}

      {loadError && (
        <p className="text-[13px] m-0" style={{ color: "var(--mg-danger,#b91c1c)" }}>
          {loadErrorIsUnavailable ? t("notAvailable") : t("loadFailed")}
        </p>
      )}

      {sections.length > 0 && (
        /*
         * Four figures, each over its own label.
         *
         * It was one grey run-on sentence - "4 lessons - 0 min - 0 free
         * preview - 2 quizzes" - set at the same weight and colour as a hint,
         * where the numbers are the whole point and none of them stood out
         * from the words around them. You cannot scan a sentence for a
         * number; you can scan a row of numbers.
         *
         * A zero is dimmed rather than hidden. "0 free preview" is a real and
         * actionable state - nobody can watch anything before buying - and a
         * strip whose columns come and go is one you have to re-read.
         */
        <dl className="m-0 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {[
            { key: "lessons", value: summary.lessons, label: t("statLessons") },
            { key: "minutes", value: durationLabel(t, summary.seconds), zero: summary.seconds === 0, label: t("statRuntime") },
            { key: "previews", value: summary.previews, label: t("statFreePreviews") },
            { key: "quizzes", value: summary.quizzes, label: t("statQuizzes") },
          ].map((stat) => (
            <div key={stat.key} className="cb2-card px-3.5 py-2.5">
              <dt className="m-0 text-[11.5px] text-zinc-500">{stat.label}</dt>
              <dd
                className="m-0 mt-1 text-[20px] font-bold leading-none tabular-nums"
                style={{
                  fontFamily: "var(--heading-font)",
                  opacity: (stat.zero ?? stat.value === 0) ? 0.35 : 1,
                }}
              >
                {stat.value}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {/*
        * The free preview, named and in the open, above the list it applies
        * to. See PreviewPanel for why it is not an icon on a row any more.
        *
        * Under the stats strip rather than above it, because the strip answers
        * "is this a real course yet" and this answers "can anyone tell before
        * they pay" - the second question only matters once the first has an
        * answer.
        */}
      {loaded && sections.length > 0 && (
        <PreviewPanel
          previews={summary.previews}
          seconds={summary.previewSeconds}
          lastFreeTitle={previewTargets.lastFreeTitle}
          hasLessons={summary.lessons > 0}
          busy={busy}
          onFirstLesson={() => {
            if (previewTargets.firstLessonId) applyBoundary(previewTargets.firstLessonId);
          }}
          onFirstSection={() => {
            if (previewTargets.firstSectionLastLessonId) {
              applyBoundary(previewTargets.firstSectionLastLessonId);
            }
          }}
          onRemove={() => applyBoundary(null)}
          footer={visibilityRow}
        />
      )}

      {/* Before there is a Free preview card to sit in (an empty course), the row stands alone. */}
      {loaded && sections.length === 0 && visibilityRow && (
        <div className="cb2-card cb2-panel">{visibilityRow}</div>
      )}

      {loaded && sections.length === 0 && (
        /*
         * The empty state is a SECTION, not a bare drop zone.
         *
         * Same card, same controls and same order as a real one, so the first
         * thing an author sees is the shape of the thing they are building.
         * Every control on it writes the section first (materialiseFirstSection)
         * and then does what was asked, so nothing is stored for a course
         * somebody opens and walks away from.
         */
        <div className="group/section cb2-module mt-2.5">
          <div className="cb2-head">
            <span className="cb2-num">1</span>
            <InlineText
              value=""
              placeholder={t("firstSectionPlaceholder")}
              onCommit={(title) => title && run(async () => { await materialiseFirstSection(title); })}
              /* Same field as a real module's title below, because this card
                 exists to be the shape of a real one. It matters more here if
                 anything: this is the first thing an author sees, and it is
                 the only thing on the card that asks them to type. */
              className="cb2-field cb2-field--module min-w-0 flex-1"
            />
            <span className="cb2-count">{t("lessonCount", { count: 0 })}</span>
          </div>
          <div className="cb2-body">

          {/*
            * A description, before there is anything to describe.
            *
            * Writing "what this module covers" is often the FIRST thing
            * somebody does - it is the plan, and the lessons are what fills
            * it. Making it wait for a video would mean the outline cannot be
            * sketched in the order people actually think.
            */}
            <DescriptionField
              value={null}
              disabled={busy}
              addLabel={t("addSectionDescription")}
              placeholder={t("sectionDescriptionPlaceholder")}
              modalTitle={t("sectionDescriptionTitle")}
              onSave={(description) => run(async () => {
                const sectionId = await materialiseFirstSection();
                if (description) await updateSection(sectionId, { description });
                await refresh();
              })}
            />

          {/* The same row a module with lessons in it shows, so the layout does
              not rearrange itself the moment the first one lands. The drop zone
              keeps its full height here, because on an empty course it is the
              fastest way to build one. */}
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <div className="flex min-w-0 flex-1">
              {/* Both sources, on a course that has nothing in it yet. The
                  section is made at the moment one of them is answered, not
                  before: an author who opens the dialog and closes it again
                  should not be left with an empty module they did not ask
                  for. */}
              <AddLessonCard
                target={async () => ({ sectionId: await materialiseFirstSection() })}
                onFiles={dropIntoNewSection}
                onRejected={setRejected}
                onAdded={refresh}
                disabled={busy || !!bulk.progress}
              />
            </div>
            <AddCard
              compact
              title={t("addQuiz")}
              hint={t("addQuizHint")}
              disabled={busy}
              busy={busy}
              tone="quiz"
              onClick={() => void addQuiz(() => materialiseFirstSection())}
            />
            <AddCard
              compact
              title={t("addAssignment")}
              hint={t("addAssignmentHint")}
              disabled={busy}
              busy={busy}
              tone="quiz"
              onClick={() => void addAssignment(() => materialiseFirstSection())}
            />
          </div>
          </div>
        </div>
      )}

      {bulk.progress && (
        /* The filename is the BODY, not part of the headline: "Uploading 2 of 3"
           is the status and the name is which one, and running them together
           made a line that reflowed every time the file changed. */
        <UploadNotice
          tone="busy"
          icon={<Loader2 size={16} strokeWidth={2} className="animate-spin motion-reduce:animate-none" />}
          title={t("noticeUploading", { index: bulk.progress.index, total: bulk.progress.total })}
          body={bulk.progress.fileName}
          percent={Math.round(bulk.progress.percent ?? 0)}
          trailing={t("percentOnly", { percent: Math.round(bulk.progress.percent ?? 0) })}
        />
      )}

      {rejected.length > 0 && (
        /* Named, and it says where the file DOES belong - a worksheet is not a
           lesson, it is something that hangs off one. */
        <UploadNotice
          tone="caution"
          icon={<FileX2 size={16} strokeWidth={1.9} />}
          title={t("noticeNotVideoTitle", { count: rejected.length })}
          body={t("noticeNotVideoBody")}
          files={rejected}
        />
      )}

      {bulk.failed.length > 0 && (
        /* Named, not counted: the filenames are what somebody needs in order to
           drag the right ones back in. */
        <UploadNotice
          tone="problem"
          icon={<AlertCircle size={16} strokeWidth={1.9} />}
          title={t("noticeFailedTitle", { count: bulk.failed.length })}
          /*
           * ── The sentence that was missing ──────────────────────────────
           *
           * "Drop them in again to retry" used to be the ONLY thing this said,
           * and for the failure sellers actually hit it was advice that could
           * not work: the file was refused for being too large, so every retry
           * failed identically. The upload layer builds a real message and the
           * bulk handler used to discard it with a bare catch.
           *
           * So the reason leads when there is one, and the generic retry line
           * is the fallback rather than the headline.
           */
          body={bulk.error ?? t("noticeFailedRetry")}
          files={bulk.failed}
        />
      )}

      {bulk.warning && (
        /*
          * A NUDGE, not a refusal. We do not transcode, so whatever is uploaded
          * is what every learner streams on every device - but a big file is a
          * judgement call about the author's own material, not an error, and
          * blocking them over it would be the wrong trade. Said once, where
          * they can still act on it.
          */
        <UploadNotice
          tone="caution"
          icon={<Gauge size={16} strokeWidth={1.9} />}
          title={t("noticeHeavyTitle", { count: bulk.warning.split(", ").length })}
          body={t("noticeHeavyBody")}
          files={bulk.warning.split(", ")}
        />
      )}

      {/*
        * The outline's ONE DndContext, for modules and lessons alike - see
        * OUTLINE_DRAG above. The two gestures are kept apart by what they
        * carry, not by nesting: a module drag only starts from the grip in
        * its header, a lesson drag from the grip on its row, and the
        * collision rule and the keyboard getter each answer per kind.
        */}
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        /* Vertical only, and a module never outside the outline: a card that
           can be dragged off the page while the drop target stays put looks
           broken at exactly the moment it is working. */
        modifiers={[outlineModifier]}
        /* Re-measured on every frame of a drag, not once at the start. A row
           changing module grows one card and shrinks another, and the module
           boxes the collision rule reads would otherwise still be the ones
           from before it moved. */
        measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        onDragStart={onOutlineDragStart}
        onDragOver={onOutlineDragOver}
        onDragEnd={onOutlineDragEnd}
        onDragCancel={abandonLessonDrag}
      >
      <SortableContext items={sections.map((s) => s.id)} strategy={verticalListSortingStrategy}>
      {/* 22px between modules, and 10px more above the first than the gap
          the panels above use, as drawn. A plain wrapper: neither context
          above renders DOM of its own, so this changes no drag maths. */}
      {outline.length > 0 && (
      <div className="mt-2.5 flex flex-col gap-[22px]">
      {outline.map((section, sIndex) => (
        /*
          * One card per section, the v2 wizard card: white, a 2px line with a
          * 4px foot. The lift is on the ROWS, on hover, because the row is the
          * thing you act on and the card is only the thing that holds them.
          */
        /*
          * A section reorders by dragging its grip OR with the chevrons.
          * See SortableSection for why dragging a whole card is safe now.
          */
        <SortableSection key={section.id} id={section.id} dropTarget={section.id === dropTargetModuleId}>
        {({ handleProps, dragging }) => (
        <>
          <div className="cb2-head">
            {/*
              * The grip, and ONLY the grip. The header also holds the title
              * field: a header that dragged anywhere would make renaming a
              * module a gamble on whether the press was read as a drag.
              */}
            <button
              type="button"
              {...handleProps}
              aria-label={t("dragSection")}
              title={t("dragSection")}
              className="cb2-grip grid h-11 w-5 shrink-0 cursor-grab touch-none place-items-center rounded-lg border-none bg-transparent p-0 active:cursor-grabbing"
            >
              <GripVertical size={16} strokeWidth={2.4} aria-hidden="true" />
            </button>
            <span className="cb2-num">{sIndex + 1}</span>
            <InlineText
              value={section.title}
              placeholder={t("sectionTitle")}
              onCommit={(title) => title && run(async () => {
                await updateSection(section.id, { title });
                await refresh();
              })}
              /*
               * It looks like a field WITHOUT being touched or hovered.
               *
               * Two goes at this. It began as 13.5px borderless text that
               * happened to be an input, so a module title read as a heading
               * and nobody tried to click it. Making it bigger and adding a
               * hover tint fixed the size but not the substance: a hover state
               * is not an affordance on a touch screen, where there is no
               * hover, and on a desktop it still asked somebody to discover by
               * accident that a heading was typeable.
               *
               * So it wears a fill and a hairline at REST - the same treatment
               * the lesson title field inside the dialog has, so the one
               * control that renames something looks the same wherever it
               * appears. Against the module header's zinc-50 the white box is
               * what separates "the name of this module" from "a label for
               * this module".
               */
              className="cb2-field cb2-field--module min-w-0 flex-1"
            />
            {/* What the section holds, so a glance down the page answers "which
                chapter is still empty".

                On a phone a bold title, this count and two reorder tiles do not
                fit across 375px, so the count WRAPS to its own line under the
                title (cb2-count) instead of being hidden: one element either
                way, so the header still says how full the module is while a
                row is dragged in or out of it. */}
            <span className="cb2-count">
              {t("lessonCount", { count: section.lessons.filter((l) => !l.quizId).length })}
            </span>
            {/* Reorder only. Deleting the section moved to the footer, with
                the other things you can do to a section - a bin tucked between
                the title and the lesson count was a destructive action sitting
                in the middle of the row you click to rename. */}
            <div className="flex shrink-0 items-center gap-1">
              <MoveButtons
                index={sIndex}
                count={sections.length}
                onMove={(to) => run(async () => {
                  await reorderSections(productId, move(sections, sIndex, to).map((s) => s.id));
                  await refresh();
                })}
              />
            </div>
          </div>

          {/*
            * COLLAPSED while it is in the air, and this is what makes dragging
            * a module workable at all. A section is a whole card — description,
            * every lesson, footer — so carrying one means carrying a block
            * taller than the viewport, with nowhere on screen to see where it
            * would land. Hidden during the drag, what moves under the cursor is
            * the header alone: one row, the height of a line, with the list it
            * is moving through visible around it.
            */}
          {!dragging && (
          <div className="cb2-body">
          {/* Under the title, above the lessons: a chapter's blurb introduces
              what follows it, and this is the only place on the page where
              that reading order is also the editing order. */}
            <DescriptionField
              value={section.description}
              disabled={busy}
              addLabel={t("addSectionDescription")}
              placeholder={t("sectionDescriptionPlaceholder")}
              modalTitle={t("sectionDescriptionTitle")}
              onSave={(description) => run(async () => {
                await updateSection(section.id, { description });
                await refresh();
              })}
            />

          {/*
            * Where the module's own settings stop and its contents begin.
            *
            * "Describe this module" and a lesson row were the same shape in
            * the same stack, so the card read as one undifferentiated list in
            * which the first item happened to be a text field. The caption
            * costs one line and says which of the two things below the title
            * you are looking at - the same job the "Questions" caption does
            * inside a quiz, so the two levels of the builder label themselves
            * the same way.
            *
            * It is here whether or not the module has anything in it yet: the
            * add-cards underneath are contents too, and an empty module is
            * exactly the case where somebody needs telling what goes there.
            */}
          <p className="cb2-sec mt-1.5">
            {t("contentsLabel")}
          </p>

          {/* This module's rows: one sortable list inside the outline's shared
              context, so a row can leave it for another module and a row from
              another module can arrive. Drawn from `outline`, so mid-drag it
              already holds whatever is about to land in it. */}
            <SortableContext
              id={`lessons-${section.id}`}
              items={section.lessons.map((l) => l.id)}
              strategy={verticalListSortingStrategy}
            >
              {/* `empty:hidden` so a module with no rows does not spend a
                  second gap on an invisible list. */}
              <ul className="m-0 flex list-none flex-col gap-2.5 p-0 empty:hidden">
                {section.lessons.map((lesson, lIndex) => (
                  <Fragment key={lesson.id}>
                  <LessonRow
                    lesson={lesson}
                    sectionId={section.id}
                    siblingIds={section.lessons.map((l) => l.id)}
                    index={lIndex}
                    count={section.lessons.length}
                    onChanged={refresh}
                    selectTitleOnMount={lesson.id === bulk.firstCreatedId}
                    isNew={lesson.id === newQuizLessonId}
                    onSettled={() => setNewQuizLessonId(null)}
                    /*
                     * Free-ness comes from the DRAG, not from the row's saved
                     * `isPreview`, so the rows re-mark themselves as the line
                     * passes them and the thing being decided is visible while
                     * it is being decided. With no drag in progress the two are
                     * the same answer.
                     */
                    isFree={previewDrag.isFree(lesson.id)}
                    isLastFree={lesson.id === previewDrag.effectiveId}
                    onSetBoundary={applyBoundary}
                    modules={sections.map((m) => ({ id: m.id, title: m.title, lessonIds: m.lessons.map((l) => l.id) }))}
                    lifted={lesson.id === liftedLessonId}
                  />
                  {lesson.id === previewDrag.effectiveId && (
                    <PreviewBoundaryLine
                      dragging={previewDrag.dragging}
                      handleProps={previewDrag.handleProps}
                    />
                  )}
                  </Fragment>
                ))}
              </ul>
            </SortableContext>

          {/*
            * A module with nothing in it while a row is in the air: say that
            * it can take one. Without this an emptied module (its last row just
            * dragged out) is a header over two add-cards, and nothing tells the
            * author they can put the row straight back, or that an empty module
            * is a place a row can go at all. The card itself is the drop target
            * (see collisionDetection), so this is a sign, not a second target.
            *
            * The words are only shown when the host app's catalogue has them
            * (t.has): the dashed slot alone still reads as "a row goes here",
            * and a missing key must never print its own name on the page.
            */}
          {liftedLessonId && section.lessons.length === 0 && (
            <div className="cb2-drophint" data-testid="module-drop-hint">
              {t.has("dropIntoModule") ? t("dropIntoModule") : null}
            </div>
          )}

          {/*
            * Two controls, because a section holds two kinds of thing.
            *
            * There used to be three: "Add lesson", "Add a quiz" and "Drop
            * videos into this section" - and the first and third made the same
            * object. A lesson IS a video: that is what distinguishes it from a
            * quiz, and an empty lesson with no video is not a step in a course,
            * it is a placeholder somebody has to come back to. So the lesson
            * control is the drop zone: drop files on it, or click it to choose
            * them, and each file becomes a lesson.
            *
            * Attachments are deliberately NOT here. An attachment is something
            * that hangs off a lesson - the worksheet for this video - not a
            * step somebody "watches" by pressing download. It is added inside
            * a lesson, next to that lesson's video.
            */}
          {/* The two things a module can hold, side by side and equally wide -
              and the SAME row an empty module shows, so the layout does not
              rearrange itself the moment the first lesson lands. */}
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <div className="flex min-w-0 flex-1">
            <AddLessonCard
              target={{ sectionId: section.id }}
              onFiles={(files) => void bulk.upload(section.id, files)}
              onRejected={setRejected}
              onAdded={refresh}
              disabled={busy || !!bulk.progress}
            />
            </div>
            <AddCard
              compact
              title={t("addQuiz")}
              hint={t("addQuizHint")}
              disabled={busy}
              busy={busy}
              tone="quiz"
              onClick={() => void addQuiz(async () => section.id)}
            />
            <AddCard
              compact
              title={t("addAssignment")}
              hint={t("addAssignmentHint")}
              disabled={busy}
              busy={busy}
              tone="quiz"
              onClick={() => void addAssignment(async () => section.id)}
            />
          </div>

          {/* The destructive one, last and on its own, after everything you
              might have come to the footer to do. */}
            <button
              type="button"
              onClick={() => setConfirmDelete(section.id)}
              disabled={busy}
              /* The v2 ghost button in red, centred under the module: an icon
                 and a word rather than a filled bar, so the destructive control
                 is findable without being the loudest thing on the card. It
                 is 44px tall, which is what makes it a target on a phone. */
              className="cb2-gbtn cb2-gbtn--danger self-center"
            >
              <Trash2 size={16} strokeWidth={2} aria-hidden="true" />
              {t("removeSection")}
            </button>
          </div>
          )}
        </>
        )}
        </SortableSection>
      ))}
      </div>
      )}
      </SortableContext>
      </DndContext>

      {confirmDelete && (() => {
        const doomed = sections.find((s) => s.id === confirmDelete);
        if (!doomed) return null;
        const lessons = doomed.lessons.length;
        return (
          <ConfirmModal
            title={t("removeSectionConfirmTitle")}
            /*
             * Named and counted. "Are you sure?" is a question nobody can
             * answer; "Getting started and the 6 lessons in it" is the fact
             * the answer depends on, and the empty case says so instead of
             * warning about lessons that do not exist.
             */
            body={lessons > 0
              ? t("removeSectionConfirmBody", { title: doomed.title, count: lessons })
              : t("removeSectionConfirmBodyEmpty", { title: doomed.title })}
            confirmLabel={t("removeSection")}
            cancelLabel={t("cancelDescription")}
            busy={busy}
            onClose={() => setConfirmDelete(null)}
            onConfirm={() => run(async () => {
              setConfirmDelete(null);
              await deleteSection(doomed.id);
              await refresh();
            })}
          />
        );
      })()}

      {/* The course-level action, full width: it is the only thing to do on an
          outline that has no sections yet, and the one an author reaches for
          between chapters. Held back until the first read lands, because it
          writes: pressed over an outline we have not seen, it appends a module
          to a list the author cannot see the rest of. */}
      {loaded && (
        <AddCard
          className="cb2-addcard--primary mt-1.5"
          title={t("addSection")}
          hint={t("addSectionHint")}
          disabled={busy}
          busy={busy}
          onClick={() => run(async () => {
            await createSection(productId, { title: t("newSection") });
            await refresh();
          })}
        />
      )}
    </div>
    </WriteFailureProvider>
  );
}

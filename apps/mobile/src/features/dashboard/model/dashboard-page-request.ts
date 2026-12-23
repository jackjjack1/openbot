import {
  type DashboardPagePartRef,
  type DashboardPageSection,
  dashboardPageNoteGroups,
} from "@openbot/contracts/dashboard-page-document";
import type { DashboardPageView } from "@openbot/contracts/ipc";
import type { MobileTranslate } from "@openbot/i18n/mobile";

interface RequestComment {
  part: DashboardPagePartRef;
  text: string;
}

interface RequestChoice {
  part: DashboardPagePartRef;
  action: string;
  label: string;
}

export function dashboardPageRequest(
  page: Pick<DashboardPageView, "id" | "title">,
  sections: readonly DashboardPageSection[],
  {
    comments,
    choices,
    request,
  }: { comments: readonly RequestComment[]; choices: readonly RequestChoice[]; request: string },
  t: MobileTranslate,
): string {
  const { title, id } = page;
  if (comments.length === 0 && choices.length === 0) return t("dashboard.doc.prompt.ask", { title, id, request });
  const notes = [
    ...choices.map(({ part, label, action }) => ({
      partId: part.id,
      block: part.context,
      note: t("dashboard.doc.prompt.choice", { choice: label, action }),
    })),
    ...comments.map(({ part, text }) => ({
      partId: part.id,
      block: part.context,
      note: t("dashboard.doc.prompt.comment", { comment: text }),
    })),
  ];
  const parts = dashboardPageNoteGroups(notes, sections).map((group) =>
    t("dashboard.doc.prompt.part", { block: group.block, notes: group.notes.join("\n\n") }),
  );
  if (request !== "") parts.push(t("dashboard.doc.prompt.request", { request }));
  const joined = parts.join("\n\n");
  return choices.length > 0
    ? t("dashboard.doc.prompt.notes", { title, id, notes: joined })
    : t("dashboard.doc.prompt.comments", { title, id, comments: joined });
}

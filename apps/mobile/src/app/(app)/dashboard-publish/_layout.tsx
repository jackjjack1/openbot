import { SheetPageStack } from "@/shared/components/sheet-page-stack";
import { useText } from "@/shared/lib/text";

export const unstable_settings = { anchor: "index" };

export default function DashboardPublishLayout() {
  const { t } = useText();
  return <SheetPageStack title={t("dashboard.doc.publish")} />;
}

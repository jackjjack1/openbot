import { Tabs } from "heroui-native";
import type { ViewStyle } from "react-native";
import { useCSSVariable } from "uniwind";
import { haptics } from "@/shared/lib/haptics";
import { useText } from "@/shared/lib/text";
import { Bell, Inbox, Link2, SlidersHorizontal } from "@/shared/ui/icons";

const PROACTIVITY_TABS = [
  { value: "topics", icon: SlidersHorizontal, label: "followUps.topicSettings" },
  { value: "list", icon: Inbox, label: "followUps.list" },
  { value: "alerts", icon: Bell, label: "followUps.alertsTab" },
  { value: "sources", icon: Link2, label: "followUps.sources" },
] as const;

export type ProactivityTab = (typeof PROACTIVITY_TABS)[number]["value"];

const ICON_TAB: ViewStyle = { flexGrow: 1, flexShrink: 1, flexBasis: 0 };
const SELECTED_TAB: ViewStyle = { ...ICON_TAB, flexGrow: 5 };

export function ProactivityTabs({
  value,
  onChange,
}: {
  value: ProactivityTab;
  onChange: (value: ProactivityTab) => void;
}) {
  const { t } = useText();
  const foreground = String(useCSSVariable("--openbot-text-primary"));
  const muted = String(useCSSVariable("--openbot-text-grouped-secondary"));
  return (
    <Tabs
      value={value}
      onValueChange={(next) => {
        const tab = PROACTIVITY_TABS.find((candidate) => candidate.value === next);
        if (!tab || tab.value === value) return;
        void haptics.selection();
        onChange(tab.value);
      }}
    >
      <Tabs.List className="self-stretch rounded-grouped" accessibilityLabel={t("followUps.title")}>
        <Tabs.Indicator className="rounded-[13px]" />
        {PROACTIVITY_TABS.map(({ value: tab, icon: Icon, label }) => {
          const selected = tab === value;
          return (
            <Tabs.Trigger
              key={tab}
              value={tab}
              accessibilityLabel={t(label)}
              className="min-h-10 px-2"
              style={selected ? SELECTED_TAB : ICON_TAB}
            >
              <Icon size={18} color={selected ? foreground : muted} />
              {selected ? (
                <Tabs.Label numberOfLines={1} className="shrink text-sm">
                  {t(label)}
                </Tabs.Label>
              ) : null}
            </Tabs.Trigger>
          );
        })}
      </Tabs.List>
    </Tabs>
  );
}

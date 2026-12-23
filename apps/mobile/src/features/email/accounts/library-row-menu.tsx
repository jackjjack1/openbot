import { View } from "react-native";
import { useCSSVariable, useUniwind } from "uniwind";
import { MenuView } from "@/shared/components/menu-view";
import { useText } from "@/shared/lib/text";
import { Ellipsis } from "@/shared/ui/icons";

export type LibraryRowAction = "duplicate" | "delete";

export function libraryRowAction(name: string): LibraryRowAction | null {
  return name === "duplicate" || name === "delete" ? name : null;
}

export function useLibraryRowActions() {
  const { t } = useText();
  return [
    { name: "duplicate", label: t("mobile.emailAccounts.templates.duplicate") },
    { name: "delete", label: t("mobile.emailAccounts.templates.delete") },
  ];
}

export function LibraryRowMenu({
  name,
  full,
  disabled,
  onAction,
}: {
  name: string;
  full: boolean;
  disabled: boolean;
  onAction: (action: LibraryRowAction) => void;
}) {
  const { t } = useText();
  const { theme } = useUniwind();
  const muted = String(useCSSVariable("--openbot-text-grouped-secondary"));
  return (
    <MenuView
      colorScheme={theme === "dark" ? "dark" : "light"}
      actions={[
        {
          id: "duplicate",
          title: t("mobile.emailAccounts.templates.duplicate"),
          image: "doc.on.doc",
          attributes: { disabled: disabled || full },
        },
        {
          id: "delete",
          title: t("mobile.emailAccounts.templates.delete"),
          image: "trash",
          attributes: { destructive: true, disabled },
        },
      ]}
      onPressAction={({ nativeEvent }) => {
        const action = libraryRowAction(nativeEvent.event);
        if (action) onAction(action);
      }}
    >
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={t("mobile.emailAccounts.templates.more", { name })}
        className="size-9 items-center justify-center"
      >
        <Ellipsis size={20} color={muted} />
      </View>
    </MenuView>
  );
}

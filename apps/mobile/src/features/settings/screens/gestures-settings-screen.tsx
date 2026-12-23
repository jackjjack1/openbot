import { useUniwind } from "uniwind";
import { SettingsContent, SettingsRow, SettingsSection } from "@/features/settings/components/settings-content";
import { SettingsSwitch } from "@/features/settings/components/settings-controls";
import { SettingsPictureChoice } from "@/features/settings/components/settings-picture-choice";
import { SwipePicture } from "@/features/settings/components/settings-pictures";
import {
  type ChatSwipeAction,
  saveChatPullPreference,
  saveChatSwipePreference,
  useChatPullPreference,
  useChatSwipePreference,
} from "@/features/settings/model/chat-swipe";
import { saveDrawerSwipePreference, useDrawerSwipePreference } from "@/features/settings/model/drawer-swipe";
import { useSaveFailure } from "@/shared/lib/save-failure";
import { useText } from "@/shared/lib/text";
import { END_X } from "@/shared/lib/text-direction";

export function GesturesSettingsScreen() {
  const { t } = useText();
  const { theme } = useUniwind();
  const dark = theme === "dark";
  const drawerSwipe = useDrawerSwipePreference();
  const chatSwipe = useChatSwipePreference();
  const chatPull = useChatPullPreference();
  const drawerSave = useSaveFailure();
  const swipeSave = useSaveFailure();
  const pullSave = useSaveFailure();
  const chatSwipeLabel =
    END_X === 1 ? t("mobile.settings.conversations.swipeLeft") : t("mobile.settings.conversations.swipeRight");

  return (
    <SettingsContent>
      <SettingsSection failure={drawerSave.failure} footer={t("mobile.settings.gestures.drawerSwipeFooter")}>
        <SettingsRow>
          <SettingsSwitch
            value={drawerSwipe.enabled}
            disabled={!drawerSwipe.ready || drawerSwipe.saving}
            label={t("mobile.settings.gestures.drawerSwipe")}
            dark={dark}
            onValueChange={(enabled) => {
              drawerSave.clear();
              void saveDrawerSwipePreference(enabled).catch(drawerSave.fail);
            }}
          />
        </SettingsRow>
      </SettingsSection>
      <SettingsSection
        title={chatSwipeLabel}
        failure={swipeSave.failure}
        footer={t("mobile.settings.conversations.swipeFooter")}
      >
        <SettingsPictureChoice<ChatSwipeAction>
          label={chatSwipeLabel}
          value={chatSwipe.action}
          disabled={!chatSwipe.ready}
          options={[
            {
              value: "question",
              label: t("mobile.settings.conversations.swipeQuestion"),
              picture: (play) => <SwipePicture target="question" play={play} />,
            },
            {
              value: "threads",
              label: t("mobile.settings.conversations.swipeThreads"),
              picture: (play) => <SwipePicture target="threads" play={play} />,
            },
            {
              value: "browser",
              label: t("mobile.settings.conversations.swipeBrowser"),
              picture: (play) => <SwipePicture target="browser" play={play} />,
            },
            {
              value: "off",
              label: t("mobile.settings.conversations.swipeOff"),
              picture: (play) => <SwipePicture target="off" play={play} />,
            },
          ]}
          onChange={(next) => {
            swipeSave.clear();
            void saveChatSwipePreference(next).catch(swipeSave.fail);
          }}
        />
      </SettingsSection>
      <SettingsSection failure={pullSave.failure} footer={t("mobile.settings.conversations.pullInfoFooter")}>
        <SettingsRow>
          <SettingsSwitch
            value={chatPull.enabled}
            disabled={!chatPull.ready}
            label={t("mobile.settings.conversations.pullInfo")}
            dark={dark}
            onValueChange={(enabled) => {
              pullSave.clear();
              void saveChatPullPreference(enabled).catch(pullSave.fail);
            }}
          />
        </SettingsRow>
      </SettingsSection>
    </SettingsContent>
  );
}

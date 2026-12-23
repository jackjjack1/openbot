import type { HostTimezoneSettings, OpenBotDesktopApi } from "@openbot/contracts/ipc";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle, SearchSelect } from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { Show } from "solid-js";
import { ServerSettingPendingControl } from "./ServerSettingPendingControl";
import { defineServerSettingStore, type RunServerSettingAction } from "./server-setting-store";

export type HostTimezoneCalls = Pick<OpenBotDesktopApi["hostAdmin"], "getTimezone" | "setTimezone">;

export interface ServerTimezoneOptions {
  calls?: HostTimezoneCalls;
}

const zoneNameCache = new Map<string, string>();

function zoneNames(locale: string, zone: string): string {
  const key = `${locale} ${zone}`;
  let names = zoneNameCache.get(key);
  if (names === undefined) {
    names = [...new Set([locale, "en"])]
      .map((language) => {
        try {
          return new Intl.DateTimeFormat(language, { timeZone: zone, timeZoneName: "longGeneric" })
            .formatToParts()
            .find((part) => part.type === "timeZoneName")?.value;
        } catch {
          return undefined;
        }
      })
      .join(" ");
    zoneNameCache.set(key, names);
  }
  return names;
}

const AUTOMATIC = "automatic";

const createSetting = defineServerSettingStore<HostTimezoneSettings>();

export function ServerTimezoneSetting(
  props: ServerTimezoneOptions & {
    serverId: string;
    disabled: boolean;
    menuMount: HTMLElement | undefined;
    run: RunServerSettingAction;
  },
) {
  const { t, locale } = useText();
  const calls = (): HostTimezoneCalls => props.calls ?? window.openbot.hostAdmin;
  const { settings, loadError, save } = createSetting({
    serverId: () => props.serverId,
    read: (serverId) => calls().getTimezone(serverId),
    loadFailed: () => t("server.settings.timezoneLoadFailed"),
    run: (key, action) => props.run(key, action),
  });

  const zones = () => {
    const chosen = settings()?.timezone;
    const known = ["UTC", ...Intl.supportedValuesOf("timeZone").filter((zone) => zone !== "UTC")];
    return [AUTOMATIC, ...(chosen && !known.includes(chosen) ? [chosen] : []), ...known];
  };
  const label = (zone: string) =>
    zone === AUTOMATIC
      ? t("server.settings.timezoneAutomatic", { zone: settings()?.systemTimezone ?? "" })
      : zone.replaceAll("_", " ");
  const searchText = (zone: string) =>
    zone === AUTOMATIC ? label(zone) : `${zone} ${label(zone)} ${zoneNames(locale(), zone)}`;

  function choose(zone: string | null): void {
    const current = settings();
    if (zone === null || !current || zone === (current.timezone ?? AUTOMATIC)) return;
    save("timezone", (serverId) => calls().setTimezone(zone === AUTOMATIC ? null : zone, serverId));
  }

  return (
    <Item>
      <ItemContent>
        <ItemTitle id="server-settings-timezone-label">{t("server.settings.timezone")}</ItemTitle>
        <ItemDescription>{loadError() ?? t("server.settings.timezoneDescription")}</ItemDescription>
      </ItemContent>
      <Show
        when={settings()}
        fallback={
          <Show when={loadError() === null}>
            <ServerSettingPendingControl wide />
          </Show>
        }
      >
        {(current) => (
          <ItemActions>
            <SearchSelect<string>
              class="settings-modal-select settings-modal-link-select"
              options={zones()}
              value={current().timezone ?? AUTOMATIC}
              label={label}
              optionTextValue={searchText}
              disabled={props.disabled}
              placement="bottom-end"
              mount={props.menuMount}
              size="sm"
              aria-labelledby="server-settings-timezone-label"
              onChange={choose}
            />
          </ItemActions>
        )}
      </Show>
    </Item>
  );
}

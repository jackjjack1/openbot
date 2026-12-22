import type { AppMessages } from "./messages/en/index";
import type { AppMobileMessages } from "./messages/en/mobile";

export const SETTING_NAME_KEYS = [
  "followUps.list",
  "followUps.title",
  "server.mcp.title",
  "server.rail.settings",
  "server.settings.agentDefaultsTitle",
  "server.settings.desktopTitle",
  "server.settings.generalTitle",
  "server.settings.importTitle",
  "server.settings.membersTitle",
  "server.settings.memoryTitle",
  "server.settings.providersTitle",
  "server.settings.transferTitle",
  "server.settings.vaultTitle",
] as const satisfies readonly (keyof AppMessages)[];

export const PHONE_SETTING_NAME_KEYS = [
  "mobile.app.route.remoteDesktop",
  "mobile.server.drawer.serverSettings",
  "mobile.server.incomingMcp.title",
  "mobile.server.route.agents",
  "mobile.server.settings.importAgents",
  "mobile.server.settings.members",
  "mobile.server.settings.providers",
  "mobile.server.settings.transfer",
  "mobile.server.settings.vault",
] as const satisfies readonly (keyof AppMobileMessages)[];

export type SettingNameKey = (typeof SETTING_NAME_KEYS)[number];
export type PhoneSettingNameKey = (typeof PHONE_SETTING_NAME_KEYS)[number];

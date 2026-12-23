import type { OpenBotDesktopApi } from "@openbot/contracts/ipc";

export interface OnboardingPort {
  getSetupState: OpenBotDesktopApi["getSetupState"];
  analyzeSetupHistory: OpenBotDesktopApi["analyzeSetupHistory"];
  saveSetup: OpenBotDesktopApi["saveSetup"];
  onSetupState: OpenBotDesktopApi["onSetupState"];
  servers: Pick<OpenBotDesktopApi["servers"], "previewInvite">;
  openUrl: OpenBotDesktopApi["openUrl"];
  getAnalyticsDefault: OpenBotDesktopApi["getAnalyticsDefault"];
}

export function onboardingPort(): OnboardingPort {
  return window.openbot;
}

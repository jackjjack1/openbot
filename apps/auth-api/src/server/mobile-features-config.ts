import type { MobileFeatureConfig, MobileLatestVersions } from "@openbot/contracts/mobile-features";

export const MOBILE_FEATURE_CONFIG: MobileFeatureConfig = {
  cloudServers: {
    ios: { upTo: "1.4.18" },
    android: { upTo: "1.4.18" },
  },
  browser: {
    ios: { upTo: "1.4.18" },
    android: { upTo: "1.4.18" },
  },
  billing: {
    ios: { upTo: "1.4.18" },
    android: { upTo: "1.4.18" },
  },
  webViewTeamTransport: {
    ios: { upTo: "0" },
    android: { upTo: "0" },
  },
};

export const MOBILE_LATEST_VERSIONS: MobileLatestVersions = {
  ios: "1.4.18",
  android: "1.4.18",
};

export const ANDROID_APK_FIRST_VERSION: string | null = "1.4.11";

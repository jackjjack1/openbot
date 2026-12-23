import { AppLoadingScreen } from "@openbot/ui/features/account/AppLoadingScreen";
import { startupLoadingScene } from "../../startup-animation-preference";
import { startupWindow } from "../window/startup-window";

export function WebStartingScreen() {
  return <AppLoadingScreen scene={startupLoadingScene()} appWindow={startupWindow()} />;
}

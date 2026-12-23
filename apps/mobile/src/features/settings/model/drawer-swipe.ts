import { switchPreference } from "./secure-preference";

const preference = switchPreference("openbot.mobile.drawerSwipe.v1", true);

export const useDrawerSwipePreference = preference.store;
export const loadDrawerSwipePreference = preference.load;
export const saveDrawerSwipePreference = preference.save;

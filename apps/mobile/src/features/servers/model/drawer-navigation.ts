import { type Href, router, useNavigationContainerRef } from "expo-router";
import { CommonActions, type NavigationState, type Route } from "expo-router/react-navigation";
import { useCallback } from "react";
import { isIOS } from "@/shared/lib/platform";

export const DRAWER_PAGES = {
  tasks: "/server-tasks",
  email: "/server-email",
  routines: "/server-routines",
  workflows: "/server-workflows",
  dashboard: "/server-dashboard",
  marketplace: "/server-marketplace",
  usage: "/server-usage",
  library: "/server-library",
} as const;

const pagePaths = new Set<string>(Object.values(DRAWER_PAGES));

export function isDrawerPage(pathname: string, params?: Route<string>["params"]): boolean {
  if (pathname === DRAWER_PAGES.tasks && params && "agentId" in params && params.agentId) return false;
  if (pathname === DRAWER_PAGES.dashboard && params && "pageId" in params && params.pageId) return false;
  return pagePaths.has(pathname);
}

function drawerPath(href: Href): string {
  if (typeof href === "string") return href;
  return href.pathname;
}

export function drawerRoutePath(name: string): string {
  return `/${name.replace(/\/index$/, "")}`;
}

export function activeAppStack(root: NavigationState | undefined): NavigationState | undefined {
  const route = root?.routes[root.index];
  if (route?.state?.stale !== false) return undefined;
  return route.name === "(app)" ? route.state : activeAppStack(route.state);
}

export function usePushFromAgentList() {
  const navigation = useNavigationContainerRef();
  return useCallback(
    (href: Href) => {
      const params = typeof href === "string" ? undefined : href.params;
      const path = drawerPath(href);
      if (isIOS && isDrawerPage(path, params)) {
        const stack = activeAppStack(navigation.current?.getRootState());
        if (stack && stack.index > 0) {
          const agents = stack.routes.find((route) => route.name === "connected");
          const name = stack.routeNames.find((route) => drawerRoutePath(route) === path);
          if (agents && name) {
            const reset = CommonActions.reset({ ...stack, index: 1, routes: [agents, { name, params }] });
            navigation.dispatch({ ...reset, target: stack.key });
            return;
          }
        }
      }
      router.push(href);
    },
    [navigation],
  );
}

export function drawerNavigation(pathname: string, params: Route<string>["params"], href: Href) {
  const target = drawerPath(href);
  if (target === "/connected") return pathname === target ? null : "dismissTo";
  const targetParams = typeof href === "string" ? undefined : href.params;
  if (!isDrawerPage(pathname, params) || !isDrawerPage(target, targetParams)) return "push";
  if (pathname === target && params && "serverId" in params && params.serverId === targetParams?.serverId) return null;
  return "replace";
}

const DEVIN_DESKTOP_SHELL_VARIABLES = new Set(["WINDSURF_EXT_HOST_PID", "ACP_BACKEND"]);

export function removeDevinDesktopShellEnvironment(environment: NodeJS.ProcessEnv): void {
  for (const name of Object.keys(environment)) {
    if (DEVIN_DESKTOP_SHELL_VARIABLES.has(name.toUpperCase())) delete environment[name];
  }
}

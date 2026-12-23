import { useText } from "@openbot/ui/text";
import { type Accessor, createEffect, createSignal, untrack } from "solid-js";

export type RunServerSettingAction = (key: string, action: () => Promise<void>) => Promise<boolean>;

export interface ServerSettingStore<Value> {
  settings: Accessor<Value | null>;
  loadError: Accessor<string | null>;
  loaded: Accessor<boolean>;
  changed: Accessor<boolean>;
  save: (key: string, write: (serverId: string) => Promise<Value>) => void;
}

export function defineServerSettingStore<Value extends object>() {
  const lastSettings = new Map<string, Value>();

  return function createServerSettingStore(options: {
    serverId: () => string;
    read: (serverId: string) => Promise<Value>;
    loadFailed: () => string;
    run: RunServerSettingAction;
  }): ServerSettingStore<Value> {
    const { errorMessage } = useText();
    const [settings, setSettings] = createSignal<Value | null>(null);
    const [loadError, setLoadError] = createSignal<string | null>(null);
    const [loaded, setLoaded] = createSignal(false);
    const [changed, setChanged] = createSignal(false);
    let generation = 0;

    createEffect(options.serverId, (serverId) => {
      const current = ++generation;
      setSettings(() => lastSettings.get(serverId) ?? null);
      setLoadError(null);
      setLoaded(false);
      setChanged(false);
      untrack(() => options.read(serverId)).then(
        (next) => {
          if (current !== generation) return;
          lastSettings.set(serverId, next);
          setSettings(() => next);
          setLoaded(true);
        },
        (error: unknown) => {
          if (current !== generation) return;
          lastSettings.delete(serverId);
          setSettings(null);
          setLoadError(errorMessage(error, options.loadFailed()));
        },
      );
    });

    function save(key: string, write: (serverId: string) => Promise<Value>): void {
      const serverId = options.serverId();
      const request = ++generation;
      void options.run(key, async () => {
        const next = await write(serverId);
        lastSettings.set(serverId, next);
        if (request !== generation) return;
        setSettings(() => next);
        setChanged(true);
      });
    }

    return { settings, loadError, loaded, changed, save };
  };
}

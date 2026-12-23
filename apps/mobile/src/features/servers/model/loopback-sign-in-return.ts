import { type NativeModule, requireOptionalNativeModule } from "expo";

export interface LoopbackSignInReturn {
  port: number;
  path: string;
  state: string;
}

declare class SignInReturnModule extends NativeModule {
  start(port: number, path: string, state: string): Promise<void>;
  stop(): Promise<void>;
}

const native = requireOptionalNativeModule<SignInReturnModule>("OpenBotSignInReturn");

export const takesLoopbackSignInReturns = native !== null;

export async function listenForLoopbackReturn({ port, path, state }: LoopbackSignInReturn): Promise<boolean> {
  if (!native) return false;
  try {
    await native.start(port, path, state);
    return true;
  } catch {
    return false;
  }
}

export function stopLoopbackReturn(): void {
  native?.stop().catch(() => undefined);
}

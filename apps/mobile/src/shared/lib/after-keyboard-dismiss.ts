import { KeyboardController } from "react-native-keyboard-controller";

export function afterKeyboardDismiss(removeField: () => void): void {
  void KeyboardController.dismiss();
  requestAnimationFrame(removeField);
}

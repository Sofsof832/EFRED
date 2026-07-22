// lib/alert.ts
// react-native-web's Alert.alert() is a total no-op — see
// node_modules/react-native-web/src/exports/Alert/index.js, whose entire
// implementation is `static alert() {}`. On web, calling RN's Alert.alert
// shows nothing at all: no dialog, no window.confirm, and critically no
// button callbacks ever fire — including whatever destructive action was
// nested inside a confirm dialog's "onPress". That's what made "Meine
// Antworten löschen" (app/(tabs)/admin/index.tsx) look like it did
// nothing when tapped while testing via `expo start --web`: the confirm
// dialog itself never appeared, so its onPress (containing the actual
// delete RPC call) never ran, on every platform this project can
// currently be tested on in this environment.
//
// These two wrappers fall back to window.confirm/window.alert on web so
// call sites behave the same on every platform, while staying on native
// Alert.alert (untouched behavior) elsewhere.

import { Alert, Platform } from "react-native";

export function showAlert(title: string, message?: string) {
  if (Platform.OS === "web") {
    window.alert([title, message].filter(Boolean).join("\n\n"));
    return;
  }
  Alert.alert(title, message);
}

export function confirmAlert(opts: {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
}) {
  if (Platform.OS === "web") {
    // window.confirm only ever offers OK/Cancel — opts.confirmLabel/
    // cancelLabel can't be relabeled on web, but the title+message make
    // the action clear, and the actual confirm/cancel behavior is intact.
    if (window.confirm([opts.title, opts.message].filter(Boolean).join("\n\n"))) {
      opts.onConfirm();
    }
    return;
  }
  Alert.alert(opts.title, opts.message, [
    { text: opts.cancelLabel, style: "cancel" },
    { text: opts.confirmLabel, style: opts.destructive ? "destructive" : "default", onPress: opts.onConfirm },
  ]);
}

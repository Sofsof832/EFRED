// lib/ugcAlert.ts
// Shows the localized message for a UGC safety rejection (content filter,
// block, suspension — lib/ugcErrors.ts) and reports whether it did, so a
// catch block can do `if (alertIfUgcError(err, t)) return;` before its own
// generic handling.
import { showAlert } from "./alert";
import { ugcErrorMessage } from "./ugcErrors";
import type { Translations } from "./i18n";

export function alertIfUgcError(err: unknown, t: Translations): boolean {
  const msg = ugcErrorMessage(err, t.safety);
  if (!msg) return false;
  showAlert("", msg);
  return true;
}

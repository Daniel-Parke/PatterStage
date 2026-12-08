/**
 * Select whether the effect owners may start managed background work.
 * The preview opt-out requires an explicit, app-read-only startup profile.
 */
export function managedBackgroundWorkEnabled(environment = process.env): boolean {
  const mode = environment.PS_BACKGROUND_WORK;
  if (mode === undefined) return true;

  if (mode !== "off" || environment.PS_READ_ONLY !== "1") {
    throw new Error("PS_BACKGROUND_WORK must be unset or set to off with PS_READ_ONLY=1.");
  }

  return false;
}

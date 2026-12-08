import type { Harness, HarnessId } from "../api";

/** PreLab never downloads a coding agent on its own; one is installed only after
 * the user clicks its setup button. Mirrors `brand::AUTO_INSTALL_AGENT`. */
export const AUTO_INSTALL_AGENT: boolean = false;

type GateHarness = Pick<Harness, "id" | "installed" | "installBroken" | "agentReady" | "catalogPending">;

const ready = (h: GateHarness) => h.agentReady && !h.catalogPending;

/** Upstream installs OpenCode when the snapshot is settled and nothing is
 * installed. A pending snapshot must never read as "nothing installed". */
export function shouldAutoInstall(harnesses: GateHarness[] | null, remote: boolean): boolean {
  if (!AUTO_INSTALL_AGENT || remote || !harnesses?.length) return false;
  if (harnesses.some((h) => h.catalogPending)) return false;
  return harnesses.every((h) => !h.installed && !h.installBroken);
}

/** Step 1 needs local Git. With a ready agent the user picks one; with none the
 * study tools (simulator, library) still work, so the step lets them through
 * once detection has settled. */
export function canContinue({ harnesses, preferred, gitReady, checking }: {
  harnesses: GateHarness[] | null;
  preferred: HarnessId | null;
  gitReady: boolean;
  checking: boolean;
}): boolean {
  if (checking || !gitReady || harnesses === null) return false;
  if (harnesses.some(ready)) return preferred !== null;
  return !harnesses.some((h) => h.catalogPending);
}

/** The agent onboarding saves: the picked ready one, else the first listed, so
 * chat can offer to set it up later. */
export function finishHarness<T extends GateHarness>(harnesses: T[] | null, preferred: HarnessId | null): T | undefined {
  if (!harnesses?.length) return undefined;
  return harnesses.find((h) => h.id === preferred && ready(h)) ?? (harnesses.some(ready) ? undefined : harnesses[0]);
}

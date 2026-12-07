// Opens 논문 서재 in its own window. In the desktop app the window belongs to
// PreLab (src/commands/app.rs opens it on this message); in a browser it is a
// named tab, so a second click brings the same one forward.

export const LIBRARY_WINDOW_MESSAGE = "window:library";

type DesktopWindow = Window & { ipc?: { postMessage(message: string): void }; __ORX_DESKTOP__?: boolean };

export function openLibraryWindow(target: DesktopWindow = window): void {
  if (target.__ORX_DESKTOP__ && target.ipc) {
    target.ipc.postMessage(LIBRARY_WINDOW_MESSAGE);
    return;
  }
  target.open("/library", "prelab-library");
}

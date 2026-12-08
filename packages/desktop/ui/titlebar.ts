/**
 * The desktop shell's custom titlebar — ported from dsh's
 * `packages/desktop/ui/titlebar.js`.
 *
 * Upstream mounts it as an IIFE that runs on every document load of the service
 * page. In the port the same mount is an exported function so the page decides
 * when to run it (and so this file can be type-checked instead of shipped as
 * untyped script text).
 *
 * The one behaviour worth keeping verbatim is the close button's comment: asking
 * the shell to close produces `CloseRequested`, which hides the WebView2 *and*
 * the window; calling `hide()` from here would skip that handler and leave the
 * WebView2 compositing in the background.
 *
 * @module pi-extension/packages/desktop/ui/titlebar.js
 */

/** The slice of Tauri's window API this titlebar actually uses. */
interface TitlebarWindow {
  minimize(): Promise<void>;
  maximize(): Promise<void>;
  unmaximize(): Promise<void>;
  isMaximized(): Promise<boolean>;
  close(): Promise<void>;
  startDragging(): Promise<void>;
}

/** The one global the shell injects; anything else means "not in the shell". */
interface TauriGlobal {
  __TAURI__?: { window?: { getCurrentWindow(): TitlebarWindow } };
}

const TITLEBAR_ID = "ofm-titlebar";

/** Wire the three action buttons plus drag and double-click-to-maximize. */
export function mountTitlebar(): boolean {
  if (document.getElementById(TITLEBAR_ID) !== null) return false;
  const api = (window as unknown as TauriGlobal).__TAURI__?.window;
  if (api?.getCurrentWindow === undefined) return false;
  const win = api.getCurrentWindow();

  const titlebar = document.createElement("div");
  titlebar.id = TITLEBAR_ID;
  titlebar.innerHTML = `
    <div class="ofm-tb-title">OUR FREE MODEL</div>
    <div class="ofm-tb-actions">
      <button class="ofm-tb-btn minimize" title="Thu nhỏ" aria-label="Thu nhỏ"><svg viewBox="0 0 12 12"><rect x="2" y="5.5" width="8" height="1" fill="currentColor"/></svg></button>
      <button class="ofm-tb-btn maximize" title="Phóng to" aria-label="Phóng to"><svg viewBox="0 0 12 12"><rect x="2" y="2" width="8" height="8" fill="none" stroke="currentColor" stroke-width="1"/></svg></button>
      <button class="ofm-tb-btn close" title="Ẩn vào khay hệ thống" aria-label="Ẩn vào khay hệ thống"><svg viewBox="0 0 12 12"><path d="M3,3 L9,9 M9,3 L3,9" stroke="currentColor" stroke-width="1"/></svg></button>
    </div>`;
  document.body.prepend(titlebar);

  /** A failed window action must not kill the titlebar — say so and carry on. */
  const run = (action: () => Promise<unknown>): void => {
    void action().catch(() => {
      titlebar.title = "Thao tác cửa sổ thất bại, vui lòng dùng menu khay hệ thống";
    });
  };

  titlebar.querySelector<HTMLButtonElement>(".minimize")?.addEventListener(
    "click",
    () => run(() => win.minimize()),
  );
  titlebar.querySelector<HTMLButtonElement>(".maximize")?.addEventListener(
    "click",
    () =>
      run(async () => {
        if (await win.isMaximized()) await win.unmaximize();
        else await win.maximize();
      }),
  );
  // Ask the shell to close the window. Rust answers with CloseRequested, which
  // hides both the WebView2 and the window; calling win.hide() here would skip
  // that handler and leave the WebView2 compositing in the background.
  titlebar.querySelector<HTMLButtonElement>(".close")?.addEventListener(
    "click",
    () => run(() => win.close()),
  );
  titlebar.addEventListener("mousedown", (event: MouseEvent) => {
    if (event.button === 0 && !(event.target as Element | null)?.closest("button"))
      run(() => win.startDragging());
  });
  titlebar.addEventListener("dblclick", (event: MouseEvent) => {
    if (!(event.target as Element | null)?.closest("button"))
      titlebar.querySelector<HTMLButtonElement>(".maximize")?.click();
  });
  return true;
}
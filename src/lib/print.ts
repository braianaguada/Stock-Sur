const HTML_ESCAPE_MAP: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export const PRINT_FAVICON_TAG = '<link rel="icon" type="image/svg+xml" href="/favicon.svg" />';
export const PRINT_BRAND_MARK = '<img src="/favicon.svg" alt="Stock Sur" />';

export function withPrintFavicon(html: string) {
  if (html.includes('href="/favicon.svg"')) return html;
  return html.replace("</head>", `${PRINT_FAVICON_TAG}</head>`);
}

export function escapeHtml(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] ?? char);
}

export function escapeHtmlWithLineBreaks(value: unknown) {
  return escapeHtml(value).replace(/\r?\n/g, "<br />");
}

export function renderOptionalPrintMeta(label: string, value: unknown) {
  if (value === null || value === undefined || value === "") return "";
  return `<div class="meta-line"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`;
}

export function openPrintWindow(html: string, features?: string) {
  const win = window.open("", "_blank", features);
  if (!win) return null;

  writePrintWindow(win, html);

  return win;
}

export function writePrintWindow(win: Window, html: string) {
  win.document.open();
  win.document.write(withPrintFavicon(html));
  win.document.close();
  win.focus();
}

/** The popup must be reserved in the original click, before async data access.
 * Print only after the final content and its resources are ready. Keep a real
 * retry button inside the popup even when the browser suppresses automatic print. */
export async function requestPrintWhenReady(win: Window, isCurrent: () => boolean = () => true) {
  if (win.closed) return;
  const assertCurrent = () => {
    if (!isCurrent()) { if (!win.closed) win.close(); return false; }
    return !win.closed;
  };
  if (!assertCurrent()) return;
  const doc = win.document;
  for (const button of doc.querySelectorAll<HTMLButtonElement>('button[onclick="window.print()"]')) {
    button.removeAttribute("onclick");
    button.addEventListener("click", () => { if (assertCurrent()) { win.focus(); win.print(); } });
  }
  const ready = Promise.all([
    doc.fonts?.ready,
    ...Array.from(doc.images, (image) => image.complete ? Promise.resolve() : new Promise<void>((resolve) => {
      image.addEventListener("load", () => resolve(), { once: true });
      image.addEventListener("error", () => resolve(), { once: true });
    })),
  ]);
  let timeout: number | undefined;
  try {
    await Promise.race([ready, new Promise<void>(resolve => { timeout = window.setTimeout(resolve, 3000); })]);
  } finally {
    if (timeout !== undefined) window.clearTimeout(timeout);
  }
  if (!assertCurrent()) return;
  for (const logo of doc.querySelectorAll<HTMLImageElement>("img[data-company-logo]")) {
    if (!logo.complete || !logo.naturalWidth) logo.hidden = true;
  }
  win.focus();
  win.print();
}

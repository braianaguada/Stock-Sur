/** Start an actual browser-managed download, not a File System Access write
 * or a new tab. The browser decides filename conflict handling and folder prompts. */
export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    // Avoid revoking the URL while the browser is still resolving the download.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

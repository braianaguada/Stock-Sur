import { createRetryableLoader } from "@/lib/retryable-loader";

export const loadXlsx = createRetryableLoader(() => import("xlsx"));
export const loadPdfJs = createRetryableLoader(async () => {
  const module = await import("pdfjs-dist/legacy/build/pdf.mjs");
  module.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  return module;
});
export const loadTesseract = createRetryableLoader(() => import("tesseract.js"));

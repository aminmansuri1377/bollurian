"use client";

import { useEffect, useRef, useState } from "react";
import { CloseIcon } from "@/components/ui/icons";
import type { QuoteSettings, QuoteSummary } from "@/lib/price-manager/types";
import { QuotePrintDocument } from "./quote-print-document";

interface QuotePreviewProps {
  settings: QuoteSettings;
  quote: QuoteSummary;
  today: string;
  boldText: boolean;
  isPrinting: boolean;
  onPrint: () => void;
  onExportPdf: (pages: HTMLElement[]) => Promise<{ ok: boolean; message: string }>;
  onClose: () => void;
}

/**
 * Full-screen preview of the quote before printing / saving as PDF.
 * The system print dialog is not part of the page, so the visible way back is the × button here
 * (Esc works too). It is never printed (`print:hidden`); the print-only copy of the quote is rendered elsewhere.
 */
export function QuotePreview({ settings, quote, today, boldText, isPrinting, onPrint, onExportPdf, onClose }: QuotePreviewProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  async function exportPdf() {
    // Every A4 sheet of the preview becomes one PDF page, in the same order.
    const pages = Array.from(
      pageRef.current?.querySelectorAll<HTMLElement>("[data-quote-page]") ?? [],
    );
    if (!pages.length) return;
    setResult(null);
    const outcome = await onExportPdf(pages);
    if (outcome.message) setResult(outcome);
  }

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      opener?.focus();
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="پیش‌نمایش پیش‌فاکتور"
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col bg-[#e6ebf2] outline-none print:hidden"
    >
      <header className="flex h-[64px] shrink-0 items-center justify-between gap-4 border-b border-outline/40 bg-white px-6">
        <div className="flex items-center gap-5">
          <h2 className="text-[16px] font-medium">پیش‌نمایش پیش‌فاکتور</h2>
          <button
            type="button"
            onClick={exportPdf}
            disabled={isPrinting}
            className="h-[40px] cursor-pointer rounded-full bg-linear-to-r from-brand to-brand-end px-6 text-[13px] text-white outline-none transition-shadow hover:shadow-lg hover:shadow-brand/15 focus-visible:ring-4 focus-visible:ring-brand/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPrinting ? "در حال ساخت PDF…" : "ذخیره PDF"}
          </button>
          <button
            type="button"
            onClick={onPrint}
            disabled={isPrinting}
            className="h-[40px] cursor-pointer rounded-full border border-brand px-6 text-[13px] text-brand outline-none transition-colors hover:bg-lavender/50 focus-visible:ring-4 focus-visible:ring-brand/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            چاپ
          </button>
        </div>
        <button
          type="button"
          aria-label="بستن پیش‌نمایش"
          title="بستن (Esc)"
          onClick={onClose}
          className="grid size-10 cursor-pointer place-items-center rounded-full text-brand outline-none transition-colors hover:bg-lavender/60 focus-visible:ring-2 focus-visible:ring-brand"
        >
          <CloseIcon className="size-6" />
        </button>
      </header>
      {result && (
        <div
          role="status"
          className={`flex shrink-0 items-start justify-between gap-4 border-b px-6 py-3 text-[13px] leading-6 ${result.ok ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-amber-300 bg-amber-50 text-amber-900"}`}
        >
          <p dir="auto" className="whitespace-pre-line break-all">{result.message}</p>
          <button type="button" aria-label="بستن پیام" onClick={() => setResult(null)} className="shrink-0 cursor-pointer rounded-full p-1 outline-none focus-visible:ring-2 focus-visible:ring-brand">
            <CloseIcon className="size-5" />
          </button>
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-6 py-8">
        {/* The document renders its own A4 sheets; they are stacked like pages of paper. */}
        <div ref={pageRef} className="mx-auto w-[794px]">
          <QuotePrintDocument settings={settings} quote={quote} today={today} preview boldText={boldText} />
        </div>
      </div>
    </div>
  );
}

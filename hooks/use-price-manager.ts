"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CLIENT_PRODUCTS } from "@/lib/price-manager/client-products";
import { normalizeClientRailSelection, selectClientRailType, withClientQuoteDefaults } from "@/lib/price-manager/client-rules";
import { buildQuote } from "@/lib/price-manager/calculations";
import { INITIAL_SETTINGS } from "@/lib/price-manager/constants";
import { createDemoSettings, resetSessionSettings, updateNumericSetting } from "@/lib/price-manager/settings";
import {
  downloadBackup,
  getDatabasePath,
  loadSettings,
  saveQuote,
  saveSettings,
} from "@/lib/price-manager/persistence";
import { renderPagesToPdf, savePdf } from "@/lib/price-manager/pdf-export";
import type { LoadStatus, QuoteSettings, RailType } from "@/lib/price-manager/types";

export function usePriceManager() {
  const [settings, setSettings] = useState<QuoteSettings>(INITIAL_SETTINGS);
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [message, setMessage] = useState("");
  const [databasePath, setDatabasePath] = useState("");
  const [isPrinting, setIsPrinting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [today, setToday] = useState("");

  useEffect(() => {
    let cancelled = false;
    setToday(new Date().toLocaleDateString("fa-IR"));

    async function initialize() {
      try {
        const saved = await loadSettings();
        if (cancelled) return;
        setSettings({ ...resetSessionSettings(saved), railTypes: normalizeClientRailSelection(saved.railTypes) });
        setStatus("ready");
        try {
          const path = await getDatabasePath();
          if (!cancelled) setDatabasePath(path);
        } catch {
          // A failed path label must not prevent the app from using loaded data.
        }
      } catch (error) {
        console.error("Loading saved settings failed", error);
        if (!cancelled) {
          setStatus("error");
          setMessage("بارگذاری اطلاعات ناموفق بود. برای جلوگیری از بازنویسی داده‌ها، برنامه را ببندید و دوباره باز کنید.");
        }
      }
    }

    void initialize();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (status !== "ready") return;
    void saveSettings(settings).catch((error: unknown) => {
      console.error("Saving settings failed", error);
      setMessage("ذخیره اطلاعات ناموفق بود. پیش از خروج، یک نسخه پشتیبان دریافت کنید.");
    });
  }, [settings, status]);

  const quoteSettings = useMemo(() => withClientQuoteDefaults(settings), [settings]);
  const quote = useMemo(() => buildQuote(CLIENT_PRODUCTS, quoteSettings), [quoteSettings]);

  const updateSettings = useCallback((patch: Partial<QuoteSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  }, []);

  const updatePrice = useCallback((key: string, value: number | null) => {
    setSettings((current) => updateNumericSetting(current, "prices", key, value));
  }, []);

  const updatePreviousPrice = useCallback((key: string, value: number | null) => {
    setSettings((current) => updateNumericSetting(current, "previousPrices", key, value));
  }, []);

  function resetDemo() {
    if (status !== "ready") return;
    const confirmed = window.confirm("قیمت‌ها به مقدار نمونهٔ اولیه برگردند و تعدادهای دستی پاک شوند؟ قبل از بازنشانی، فایل پشتیبان دریافت می‌شود.");
    if (!confirmed) return;
    try {
      downloadBackup(settings);
      setSettings(createDemoSettings(settings));
      setMessage("قیمت‌های نمونه بارگذاری شد. نام و تلفن مشتری حفظ شد.");
    } catch (error) {
      console.error("Demo reset backup failed", error);
      setMessage("تهیه پشتیبان ناموفق بود؛ اطلاعات بازنشانی نشد.");
    }
  }

  const updateRailType = useCallback((slot: 0 | 1, type: RailType) => {
    setSettings((current) => ({ ...current, railTypes: selectClientRailType(current.railTypes, slot, type) }));
  }, []);

  const updateBrand = useCallback((id: string, brand: string) => {
    setSettings((current) => ({ ...current, brands: { ...current.brands, [id]: brand } }));
  }, []);

  const toggleProduct = useCallback((id: string) => {
    setSettings((current) => ({
      ...current,
      excluded: current.excluded.includes(id)
        ? current.excluded.filter((productId) => productId !== id)
        : [...current.excluded, id],
    }));
  }, []);

  /** Shared by the "خروجی PDF" button and the print button of the preview. */
  function checkQuoteIsPrintable(): boolean {
    if (quote.incompleteRows.length) {
      setMessage(`قیمت یا تعداد ${quote.incompleteRows.length} ردیف کامل نیست. پیش از صدور PDF آن‌ها را تکمیل کنید.`);
      return false;
    }
    if (!quote.enabledRows.length) {
      setMessage("حداقل یک محصول برای صدور پیش‌فاکتور انتخاب کنید.");
      return false;
    }
    return true;
  }

  /** "خروجی PDF": opens the in-app preview, which has its own close (×) button. */
  function openPreview() {
    if (status !== "ready" || isPrinting) return;
    if (checkQuoteIsPrintable()) setPreviewOpen(true);
  }

  const closePreview = useCallback(() => setPreviewOpen(false), []);

  /** The history record is a courtesy copy: a database problem must never stop the PDF / print. */
  function recordQuote() {
    saveQuote(quoteSettings, quote).catch((error) => console.error("Saving the quote history failed", error));
  }

  /** System print dialog (kept as a second route; some company PCs block or lack a PDF printer). */
  async function printQuote() {
    if (status !== "ready" || isPrinting) return;
    if (!checkQuoteIsPrintable()) {
      setPreviewOpen(false);
      return;
    }
    setIsPrinting(true);
    try {
      recordQuote();
      await document.fonts.ready;
      window.print();
    } catch (error) {
      console.error("Printing failed", error);
      setMessage("باز کردن پنجره چاپ ممکن نشد؛ از دکمه «ذخیره PDF» استفاده کنید.");
    } finally {
      setIsPrinting(false);
    }
  }

  /** Printer-independent PDF file. Resolves to a message for the preview window (success or failure). */
  async function exportPdf(pages: HTMLElement[]): Promise<{ ok: boolean; message: string }> {
    if (status !== "ready" || isPrinting) return { ok: false, message: "" };
    if (!checkQuoteIsPrintable()) {
      setPreviewOpen(false);
      return { ok: false, message: "" };
    }
    setIsPrinting(true);
    try {
      recordQuote();
      const bytes = await renderPagesToPdf(pages);
      const location = await savePdf(bytes, quoteSettings.quoteNumber);
      return { ok: true, message: location ? `فایل PDF ذخیره شد:\n${location}` : "فایل PDF دانلود شد." };
    } catch (error) {
      console.error("Exporting PDF failed", error);
      return { ok: false, message: "ساخت فایل PDF ناموفق بود. دوباره تلاش کنید یا از دکمه «چاپ» استفاده کنید." };
    } finally {
      setIsPrinting(false);
    }
  }

  return {
    settings, status, quote, message, setMessage,
    databasePath, today, isPrinting, previewOpen,
    updateSettings, updatePrice, updatePreviousPrice, updateBrand, updateRailType, toggleProduct, resetDemo,
    openPreview, closePreview, printQuote, exportPdf,
  };
}

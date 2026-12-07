"use client";

import Image from "next/image";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { groupRowsByCategory } from "@/lib/price-manager/calculations";
import { formatMoney } from "@/lib/price-manager/format";
import {
  computeQuotePages,
  MIN_ROW_GAP,
  QUOTE_CONTENT_WIDTH,
  QUOTE_PAGE_HEIGHT,
  QUOTE_PAGE_PADDING,
  QUOTE_PAGE_WIDTH,
  ROW_GAP_X,
  type QuoteLayoutMetrics,
  type QuotePagePlan,
} from "@/lib/price-manager/print-layout";
import type { QuoteSection, QuoteSettings, QuoteSummary } from "@/lib/price-manager/types";
import { HeroLogo } from "./hero-logo";
import { QuoteMetadata } from "./quote-metadata";
import { QuotePrintRow } from "./quote-print-row";

interface QuotePrintDocumentProps {
  settings: QuoteSettings;
  quote: QuoteSummary;
  today: string;
  /** On-screen preview (inside the preview window) instead of the print-only copy. */
  preview?: boolean;
  /** Same visual preference as the desktop list; it must also affect preview/PDF. */
  boldText?: boolean;
}

// React warns about useLayoutEffect during server rendering; the quote is client-only.
const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

const tableClassName = (boldText: boolean) =>
  `w-full table-fixed border-separate text-[12px] leading-[14px] ${
    boldText ? "font-bold" : "font-normal"
  }`;

/** Vertical air between products comes from `border-spacing`. */
const tableSpacing = (rowGap: number) => ({ borderSpacing: `${ROW_GAP_X}px ${rowGap}px` });

const COLUMN_WIDTHS = (
  <colgroup>
    <col className="w-[42%]" />
    <col className="w-[14%]" />
    <col className="w-[22%]" />
    <col className="w-[22%]" />
  </colgroup>
);

function QuoteTableHead() {
  return (
    <thead data-quote-table-head className="[display:table-header-group]">
      <tr>
        {["شرح کالا / برند", "تعداد", "قیمت واحد (تومان)", "مبلغ کل (تومان)"].map((label) => (
          <th
            key={label}
            className="h-7 rounded-full bg-lavender px-2 py-1 align-middle text-center font-medium leading-[14px]"
          >
            {label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function SectionTitleRow({ label }: { label: string }) {
  return (
    <tr data-quote-section-title className="break-after-avoid break-inside-avoid [page-break-after:avoid]">
      <th
        colSpan={4}
        className="h-6 rounded-full bg-lavender px-3 py-1 text-right align-middle text-[10px] font-medium leading-[14px]"
      >
        {label}
      </th>
    </tr>
  );
}

function SectionSubtotalRow({ label, subtotal }: { label: string; subtotal: number }) {
  return (
    <tr data-quote-section-subtotal className="break-inside-avoid [page-break-inside:avoid]">
      <td colSpan={3} className="px-3 py-1 text-left align-middle text-[15px] font-semibold">
        جمع {label}
      </td>
      <td className="whitespace-nowrap rounded-[14px] border border-brand px-1 py-1 text-center align-middle text-[14px] font-semibold tabular-nums">
        <span className="inline-flex items-baseline justify-center gap-1">
          <bdi>{formatMoney(subtotal)}</bdi>
          <span className="text-[8px] text-brand/65">تومان</span>
        </span>
      </td>
    </tr>
  );
}

function QuoteHeader({ settings, today }: { settings: QuoteSettings; today: string }) {
  return (
    <header data-quote-header className="mb-5 break-inside-avoid">
      <Image
        src="/logo.png"
        alt="Bollourian Elevator"
        width={240}
        height={83}
        className="mx-auto mb-5 h-[83px] w-[240px] object-contain"
      />
      <QuoteMetadata settings={settings} compact />
      <div className="mt-3 flex justify-between text-[10px]">
        <span>مشتری: {settings.customer || "—"}</span>
        <span>
          تلفن: <bdi>{settings.customerPhone || "—"}</bdi>
        </span>
        <span>شماره: {settings.quoteNumber || "—"}</span>
        <span>تاریخ: {today}</span>
      </div>
    </header>
  );
}

function QuoteFooter({
  sections,
  total,
  spread = false,
}: {
  sections: QuoteSection[];
  total: number;
  /** Alone on its sheet: the blocks share the full sheet height instead of its top. */
  spread?: boolean;
}) {
  return (
    <footer
      data-quote-footer
      className={
        spread ? "flex flex-1 flex-col justify-between break-inside-avoid" : "mt-4 break-inside-avoid"
      }
    >
      <div>
        {/* خلاصه مجدد جمع بخش‌ها */}
        {sections.length > 1 && (
        <div className="mt-5 grid grid-cols-3 gap-2 break-inside-avoid">
        {sections
          .filter((section) => section.hasSubtotal)
          .map((section) => (
            <div
              key={section.category}
              className="flex flex-col items-center gap-1 rounded-3xl border border-brand bg-white px-2 py-1.5"
            >
              <span className="text-[12px] font-bold text-brand">
                جمع {section.label}:
              </span>

              <strong className="whitespace-nowrap text-[12px] font-bold tabular-nums text-brand">
                <bdi>{formatMoney(section.subtotal)}</bdi>
                <span className="mr-1 text-[9px] font-medium">تومان</span>
              </strong>
            </div>
          ))}
      </div>
      )}
        <div className="flex justify-end pt-2">
          <div
            dir="rtl"
            className="mt-5 flex py-2 w-full items-center justify-between gap-4 rounded-full border-2 border-brand px-10"
          >
            <strong className="shrink-0 text-[13px] font-bold text-brand">
              جمع کل هزینه ها:
            </strong>

            <div className="flex h-[42px]  items-center justify-center gap-2 rounded-full bg-white text-[17px] font-semibold text-brand tabular-nums">
              <bdi>{formatMoney(total)}</bdi>
              <span className="text-[12px] font-medium">تومان</span>
            </div>
          </div>
        </div>
      </div>
      <div className="mt-7 flex justify-around text-[10px]">
        <span>مهر و امضای فروشنده</span>
        <span>امضای خریدار</span>
      </div>
      <div aria-hidden="true" className="mt-5 border-t border-outline/30 pt-4 pb-2">
        <HeroLogo className="mx-auto block h-auto w-[360px] text-brand" />
      </div>
    </footer>
  );
}

/** The table body of one sheet: its section chunks, in order. */
function PageTable({
  plan,
  boldText,
  rowGap,
}: {
  plan: QuotePagePlan;
  boldText: boolean;
  rowGap: number;
}) {
  return (
    <table className={tableClassName(boldText)} style={tableSpacing(rowGap)}>
      {COLUMN_WIDTHS}
      <QuoteTableHead />
      <tbody>
        {plan.chunks.map((chunk) => (
          <Fragment key={`${chunk.category}-${chunk.firstRowNumber}`}>
            {chunk.showTitle && <SectionTitleRow label={chunk.label} />}
            {chunk.rows.map((row, index) => (
              <QuotePrintRow
                key={row.product.id}
                row={row}
                rowNumber={chunk.firstRowNumber + index}
              />
            ))}
            {chunk.showSubtotal && (
              <SectionSubtotalRow label={chunk.label} subtotal={chunk.subtotal} />
            )}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

function QuotePage({
  plan,
  sections,
  quote,
  settings,
  today,
  boldText,
  rowGap,
}: {
  plan: QuotePagePlan;
  sections: QuoteSection[];
  quote: QuoteSummary;
  settings: QuoteSettings;
  today: string;
  boldText: boolean;
  rowGap: number;
}) {
  const spread = plan.showFooter && plan.chunks.length === 0;

  return (
    <div
      data-quote-page
      className={`relative shrink-0 bg-white shadow-lg shadow-brand/15 ${spread ? "flex flex-col" : ""}`}
      style={{
        width: QUOTE_PAGE_WIDTH,
        height: QUOTE_PAGE_HEIGHT,
        padding: QUOTE_PAGE_PADDING,
      }}
    >
      {plan.showHeader && <QuoteHeader settings={settings} today={today} />}
      {plan.chunks.length > 0 && <PageTable plan={plan} boldText={boldText} rowGap={rowGap} />}
      {plan.showFooter && (
        <QuoteFooter
          sections={sections}
          total={quote.total}
          spread={spread}
        />
      )}
    </div>
  );
}

/** Measured but invisible: real row heights decide the page breaks. */
function MeasurementCopy({
  measureRef,
  sections,
  settings,
  today,
  boldText,
}: {
  measureRef: RefObject<HTMLDivElement | null>;
  sections: QuoteSection[];
  settings: QuoteSettings;
  today: string;
  boldText: boolean;
}) {
  return (
    <div
      ref={measureRef}
      aria-hidden="true"
      data-quote-measure
      style={{
        position: "fixed",
        top: 0,
        left: -100000,
        width: QUOTE_CONTENT_WIDTH,
        visibility: "hidden",
        pointerEvents: "none",
        zIndex: -1,
      }}
    >
      <QuoteHeader settings={settings} today={today} />
      <table className={tableClassName(boldText)} style={tableSpacing(MIN_ROW_GAP)}>
        {COLUMN_WIDTHS}
        <QuoteTableHead />
        <tbody>
          {sections.map((section) => (
            <Fragment key={section.category}>
              <SectionTitleRow label={section.label} />
              {section.rows.map((row, index) => (
                <QuotePrintRow
                  key={row.product.id}
                  row={row}
                  rowNumber={section.firstRowNumber + index}
                />
              ))}
              {section.hasSubtotal && (
                <SectionSubtotalRow label={section.label} subtotal={section.subtotal} />
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      <QuoteFooter sections={sections} total={sections.reduce((sum, section) => sum + section.subtotal, 0)} />
    </div>
  );
}

const DEFAULT_ROW_HEIGHT = 34;

function readMetrics(root: HTMLElement): QuoteLayoutMetrics {
  const height = (element: Element | null) =>
    element ? Math.ceil(element.getBoundingClientRect().height) : 0;
  const rows = new Map<string, number>();
  root.querySelectorAll<HTMLElement>("[data-quote-row]").forEach((row) => {
    const id = row.dataset.quoteRow;
    if (id) rows.set(id, Math.ceil(row.getBoundingClientRect().height) || DEFAULT_ROW_HEIGHT);
  });
  return {
    header: height(root.querySelector("[data-quote-header]")),
    head: height(root.querySelector("[data-quote-table-head]")),
    title: height(root.querySelector("[data-quote-section-title]")),
    subtotal: height(root.querySelector("[data-quote-section-subtotal]")),
    footer: height(root.querySelector("[data-quote-footer]")),
    rows,
  };
}

/** A real paginated document: each A4 sheet is rendered as a sheet, not sliced from a long scroll. */
export function QuotePrintDocument({
  settings,
  quote,
  today,
  preview = false,
  boldText = false,
}: QuotePrintDocumentProps) {
  const measureRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<QuotePagePlan[] | null>(null);
  const sections = useMemo(() => groupRowsByCategory(quote.enabledRows), [quote.enabledRows]);

  useIsomorphicLayoutEffect(() => {
    let cancelled = false;
    const root = measureRef.current;
    if (!root) return;

    function measure() {
      if (cancelled || !root) return;
      setPages(computeQuotePages(sections, readMetrics(root)));
    }

    // Row heights depend on the loaded font, so measure once more when it is ready.
    measure();
    if (document.fonts?.ready) void document.fonts.ready.then(measure).catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [sections, settings, today, boldText]);

  return (
    <>
      <MeasurementCopy
        measureRef={measureRef}
        sections={sections}
        settings={settings}
        today={today}
        boldText={boldText}
      />
      <section
        dir="rtl"
        aria-label={preview ? "پیش‌نمایش پیش‌فاکتور" : "نسخه چاپی پیش‌فاکتور"}
        className={
          preview
            ? "block text-brand print:hidden"
            : "hidden text-brand print:block"
        }
      >
        <div data-quote-page-wrapper className="mx-auto flex w-[794px] flex-col gap-6">
          {pages?.map((plan, index) => (
            <QuotePage
              key={index}
              plan={plan}
              sections={sections}
              quote={quote}
              settings={settings}
              today={today}
              boldText={boldText}
              rowGap={plan.rowGap}
            />
          ))}
        </div>
      </section>
    </>
  );
}

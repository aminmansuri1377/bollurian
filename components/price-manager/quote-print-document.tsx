"use client";

import Image from "next/image";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { QuoteFieldIcon } from "@/components/ui/icons";
import { groupRowsByCategory } from "@/lib/price-manager/calculations";
import { getPackageLabel } from "@/lib/price-manager/constants";
import { formatMoney, formatNumber } from "@/lib/price-manager/format";
import {
  computeQuotePages,
  getTotalPills,
  QUOTE_BOTTOM_LOGO_BOTTOM,
  QUOTE_BOTTOM_LOGO_WIDTH,
  QUOTE_COLUMNS,
  QUOTE_COLUMN_GAP,
  QUOTE_CONTENT_WIDTH,
  QUOTE_FIELDS_COLUMN_GAP,
  QUOTE_FIELDS_GAP,
  QUOTE_FIELDS_LABEL_WIDTH,
  QUOTE_FIELDS_LEFT_WIDTH,
  QUOTE_FIELDS_RIGHT_WIDTH,
  QUOTE_FIELDS_ROW_GAP,
  QUOTE_FIELDS_ROW_HEIGHT,
  QUOTE_GRAND_GAP,
  QUOTE_GRAND_HEIGHT,
  QUOTE_HEAD_HEIGHT,
  QUOTE_LOGO_GAP,
  QUOTE_LOGO_HEIGHT,
  QUOTE_LOGO_TOP,
  QUOTE_LOGO_WIDTH,
  QUOTE_PAGE_HEIGHT,
  QUOTE_PAGE_PADDING,
  QUOTE_PAGE_WIDTH,
  QUOTE_PILL_GAP,
  QUOTE_PILL_HEIGHT,
  QUOTE_ROW_GAP,
  QUOTE_ROW_HEIGHT,
  QUOTE_ROWS_GAP_UNDER_TITLE,
  QUOTE_RULE_TOP,
  QUOTE_RULE_WIDTH,
  QUOTE_SIGNATURE_GAP,
  QUOTE_TABLE_WIDTH,
  QUOTE_TITLE_AIR,
  QUOTE_TITLE_HEIGHT,
  type QuoteLayoutMetrics,
  type QuotePagePlan,
} from "@/lib/price-manager/print-layout";
import type { QuoteSection, QuoteSettings, QuoteSummary } from "@/lib/price-manager/types";
import { HeroLogo } from "./hero-logo";
import { QuotePrintRow, SectionSubtotalRow } from "./quote-print-row";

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

/** The row gap belongs to the sheet: a long startup section may use a smaller one. */
const tableStyle = (rowGap: number) =>
  ({
    width: QUOTE_TABLE_WIDTH,
    marginInline: -QUOTE_COLUMN_GAP,
    marginTop: -rowGap,
    borderSpacing: `${QUOTE_COLUMN_GAP}px ${rowGap}px`,
  }) as const;

const COLUMN_WIDTHS = (
  <colgroup>
    {QUOTE_COLUMNS.map((column) => (
      <col key={column.key} style={{ width: column.width }} />
    ))}
  </colgroup>
);

function QuoteTableHead() {
  return (
    <thead data-quote-table-head className="[display:table-header-group]">
      <tr>
        {["شرح کالا / برند", "تعداد", "قیمت واحد", "مبلغ کل"].map((label) => (
          <th
            key={label}
            className="overflow-hidden rounded-full bg-lavender px-2 text-center align-middle text-[12px] font-medium leading-[14px] whitespace-nowrap"
            style={{ height: QUOTE_HEAD_HEIGHT }}
          >
            {label}
          </th>
        ))}
      </tr>
    </thead>
  );
}

/** The section bar, repeated on every sheet of its section. */
function SectionTitleRow({ label }: { label: string }) {
  return (
    <tr data-quote-section-title className="break-after-avoid [page-break-after:avoid]">
      <th
        colSpan={4}
        className="p-0 align-top"
        style={{ height: QUOTE_TITLE_HEIGHT + QUOTE_TITLE_AIR }}
      >
        <div
          className="flex items-center justify-start overflow-hidden rounded-full bg-lavender px-3 text-[12px] font-medium leading-[14px] whitespace-nowrap"
          style={{ height: QUOTE_TITLE_HEIGHT }}
        >
          {label}
        </div>
      </th>
    </tr>
  );
}

interface InfoFieldProps {
  kind: "motor" | "package" | "stops" | "capacity";
  label: string;
  value: string;
}

function InfoField({ kind, label, value }: InfoFieldProps) {
  return (
    <div
      className="flex min-w-0 items-center overflow-hidden rounded-full border border-outline"
      style={{ height: QUOTE_FIELDS_ROW_HEIGHT }}
    >
      <dt
        className="flex h-full shrink-0 items-center justify-center gap-1.5 rounded-full bg-linear-to-r from-brand to-brand-end text-[11px] font-bold whitespace-nowrap text-white"
        style={{ width: QUOTE_FIELDS_LABEL_WIDTH }}
      >
        <QuoteFieldIcon kind={kind} className="size-[15px]" />
        {label}
      </dt>
      <dd className="min-w-0 flex-1 overflow-hidden px-3 text-center text-[12px] font-light whitespace-nowrap">
        {value}
      </dd>
    </div>
  );
}

/**
 * Page 1 only: the four quote fields, two per row, right to left.
 * The right column starts on the right with the description column's width; the
 * left column is wide and ends where the quantity column ends.
 */
function QuoteInfoBlock({ settings }: { settings: QuoteSettings }) {
  return (
    <dl
      data-quote-fields
      className="grid"
      style={{
        gridTemplateColumns: `${QUOTE_FIELDS_RIGHT_WIDTH}px ${QUOTE_FIELDS_LEFT_WIDTH}px`,
        columnGap: QUOTE_FIELDS_COLUMN_GAP,
        rowGap: QUOTE_FIELDS_ROW_GAP,
      }}
    >
      <InfoField
        kind="motor"
        label="نوع موتور:"
        value={settings.motor === "gearbox" ? "موتور گیربکس" : "موتور گیرلس"}
      />
      <InfoField kind="package" label="نوع پکیج:" value={getPackageLabel(settings.pack)} />
      <InfoField
        kind="stops"
        label="تعداد توقف:"
        value={`آسانسور ${formatNumber(settings.stops)} توقف`}
      />
      <InfoField
        kind="capacity"
        label="ظرفیت نفرات:"
        value={settings.capacity === "8" ? "۸ نفر" : "۴ تا ۶ نفر"}
      />
    </dl>
  );
}

/** The design has no customer row: it stays as one slim line above the info block. */
function CustomerLine({ settings, today }: { settings: QuoteSettings; today: string }) {
  return (
    <div
      data-quote-customer
      className="flex items-center justify-between text-[10px] leading-3 whitespace-nowrap"
    >
      <span>مشتری: {settings.customer || "—"}</span>
      <span>
        تلفن: <bdi>{settings.customerPhone || "—"}</bdi>
      </span>
      <span>شماره: {settings.quoteNumber || "—"}</span>
      <span>تاریخ: {today}</span>
    </div>
  );
}

/** Pills of the section totals (right to left) and the grand total under them. */
function QuoteTotals({
  sections,
  total,
  gap,
}: {
  sections: QuoteSection[];
  total: number;
  gap: number;
}) {
  const pills = getTotalPills(sections);
  return (
    <div data-quote-totals style={{ marginTop: gap }}>
      <div className="flex" style={{ gap: QUOTE_PILL_GAP }}>
        {pills.map((section) => (
          <div
            key={section.category}
            className="flex min-w-0 flex-1 items-center justify-center overflow-hidden rounded-full border border-brand px-2 whitespace-nowrap"
            style={{ height: QUOTE_PILL_HEIGHT }}
          >
            <span className="whitespace-nowrap text-[11px] font-bold">
              جمع کل {section.label} :
            </span>
            <strong className="mr-1.5 whitespace-nowrap text-[12px] font-bold tabular-nums">
              <bdi>{formatMoney(section.subtotal)}</bdi>
            </strong>
            <span className="mr-1 text-[8px] font-medium text-brand/70">تومان</span>
          </div>
        ))}
      </div>
      <div
        className="flex items-center justify-between overflow-hidden rounded-full border border-brand px-8 whitespace-nowrap"
        style={{ height: QUOTE_GRAND_HEIGHT, marginTop: QUOTE_GRAND_GAP }}
      >
        <strong className="text-[14px] font-bold whitespace-nowrap">جمع کل هزینه ها :</strong>
        <div className="flex items-baseline gap-2 font-light whitespace-nowrap tabular-nums" style={{ fontSize: 24 }}>
          <bdi>{formatMoney(total)}</bdi>
          <span className="text-[11px] font-medium text-brand/70">تومان</span>
        </div>
      </div>
    </div>
  );
}

function QuoteSignature() {
  return (
    <div className="flex justify-around text-[10px] whitespace-nowrap" style={{ marginTop: QUOTE_SIGNATURE_GAP }}>
      <span>مهر و امضای فروشنده</span>
      <span>امضای خریدار</span>
    </div>
  );
}

/** Anchored to the page bottom; the fading rule stays exactly below it. */
function BottomLogo({ scale }: { scale: number }) {
  return (
    <>
      <div
        className="absolute inset-x-0 flex justify-center"
        style={{ bottom: QUOTE_PAGE_HEIGHT - QUOTE_BOTTOM_LOGO_BOTTOM }}
      >
        <div style={{ width: QUOTE_BOTTOM_LOGO_WIDTH * scale }}>
          <HeroLogo className="block h-auto w-full text-brand" />
        </div>
      </div>
      <div
        aria-hidden="true"
        className="absolute bg-linear-to-r from-transparent via-brand to-transparent"
        style={{
          top: QUOTE_RULE_TOP,
          left: (QUOTE_PAGE_WIDTH - QUOTE_RULE_WIDTH) / 2,
          width: QUOTE_RULE_WIDTH,
          height: 2,
        }}
      />
    </>
  );
}

/** The table of one sheet: its section chunks, in order. */
function PageTable({ plan, boldText }: { plan: QuotePagePlan; boldText: boolean }) {
  const rowGap = plan.chunks[0]?.rowGap ?? QUOTE_ROW_GAP;
  return (
    <table data-quote-table className={tableClassName(boldText)} style={tableStyle(rowGap)}>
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
                rowHeight={chunk.rowHeight}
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
}: {
  plan: QuotePagePlan;
  sections: QuoteSection[];
  quote: QuoteSummary;
  settings: QuoteSettings;
  today: string;
  boldText: boolean;
}) {
  return (
    <div
      data-quote-page
      className="relative shrink-0 overflow-hidden bg-white shadow-lg shadow-brand/15"
      style={{ width: QUOTE_PAGE_WIDTH, height: QUOTE_PAGE_HEIGHT }}
    >
      <div
        data-quote-content
        style={{
          position: "absolute",
          top: QUOTE_LOGO_TOP,
          left: QUOTE_PAGE_PADDING,
          width: QUOTE_CONTENT_WIDTH,
        }}
      >
        <Image
          src="/logo.png"
          alt="Bollourian Elevator"
          width={QUOTE_LOGO_WIDTH}
          height={QUOTE_LOGO_HEIGHT}
          style={{ width: QUOTE_LOGO_WIDTH, height: QUOTE_LOGO_HEIGHT }}
          className="mx-auto block object-contain"
        />

        {plan.showFields ? (
          <>
            <div style={{ height: 6 }} />
            <CustomerLine settings={settings} today={today} />
            <div style={{ height: 14 }} />
            <QuoteInfoBlock settings={settings} />
            <div style={{ height: QUOTE_FIELDS_GAP }} />
          </>
        ) : (
          <div style={{ height: QUOTE_LOGO_GAP }} />
        )}

        {plan.chunks.length === 0 && <div style={{ height: QUOTE_ROWS_GAP_UNDER_TITLE }} />}
        {plan.chunks.length > 0 && <PageTable plan={plan} boldText={boldText} />}

        {plan.showTotals && (
          <QuoteTotals
            sections={sections}
            total={quote.total}
            gap={plan.totalsGap - QUOTE_ROW_GAP}
          />
        )}
        {plan.showSignature && <QuoteSignature />}
      </div>

      {plan.showLogo && <BottomLogo scale={plan.logoScale} />}
    </div>
  );
}

/** Measured but invisible: real row heights decide the page breaks. */
function MeasurementCopy({
  measureRef,
  sections,
  boldText,
}: {
  measureRef: RefObject<HTMLDivElement | null>;
  sections: QuoteSection[];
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
      <table className={tableClassName(boldText)} style={tableStyle(QUOTE_ROW_GAP)}>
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
    </div>
  );
}

const DEFAULT_ROW_HEIGHT = QUOTE_ROW_HEIGHT;

function readMetrics(root: HTMLElement): QuoteLayoutMetrics {
  const rows = new Map<string, number>();
  const elements = Array.from(root.querySelectorAll<HTMLElement>("[data-quote-row]"));
  elements.forEach((row) => {
    const id = row.dataset.quoteRow;
    if (!id) return;
    const measured = Math.round(row.getBoundingClientRect().height * 10) / 10;
    rows.set(id, measured > 0 ? measured : DEFAULT_ROW_HEIGHT);
  });
  // The table's border-spacing can round on the screen; paginate with what is drawn.
  let rowGap: number | undefined;
  if (elements.length > 1) {
    const first = elements[0].getBoundingClientRect();
    const second = elements[1].getBoundingClientRect();
    const measured = Math.round((second.top - first.top - first.height) * 10) / 10;
    if (measured > 0 && measured < 40) rowGap = measured;
  }
  return { rows, rowGap };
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
  const sections = useMemo(
    () => groupRowsByCategory(quote.enabledRows),
    [quote.enabledRows],
  );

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
      <MeasurementCopy measureRef={measureRef} sections={sections} boldText={boldText} />
      <section
        dir="rtl"
        aria-label={preview ? "پیش‌نمایش پیش‌فاکتور" : "نسخه چاپی پیش‌فاکتور"}
        className={preview ? "block text-brand print:hidden" : "hidden text-brand print:block"}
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
            />
          ))}
        </div>
      </section>
    </>
  );
}

import Image from "next/image";
import { groupRowsByCategory } from "@/lib/price-manager/calculations";
import { formatMoney } from "@/lib/price-manager/format";
import type { QuoteSettings, QuoteSummary } from "@/lib/price-manager/types";
import { HeroLogo } from "./hero-logo";
import { QuotePrintRow } from "./quote-print-row";
import { QuoteMetadata } from "./quote-metadata";
import { PricingSourceNotice } from "./pricing-source-notice";

interface QuotePrintDocumentProps {
  settings: QuoteSettings;
  quote: QuoteSummary;
  today: string;
  /** On-screen preview (inside the preview window) instead of the print-only copy. */
  preview?: boolean;
  /** Same visual preference as the desktop list; it must also affect preview/PDF. */
  boldText?: boolean;
}

/** A real paginated table: no hero, controls, screenshots, or clipped long lists. */
export function QuotePrintDocument({
  settings,
  quote,
  today,
  preview = false,
  boldText = false,
}: QuotePrintDocumentProps) {
  return (
    <section
      dir="rtl"
      aria-label={preview ? "پیش‌نمایش پیش‌فاکتور" : "نسخه چاپی پیش‌فاکتور"}
      className={
        preview
          ? "block text-brand print:hidden"
          : "hidden text-brand print:block"
      }
    >
      <header className="mb-5 break-inside-avoid">
        <Image
          src="/logo.png"
          alt="Bollourian Elevator"
          width={240}
          height={83}
          className="mx-auto mb-5 h-[83px] w-[240px] object-contain"
        />
        <QuoteMetadata settings={settings} compact />
        {/* <PricingSourceNotice settings={settings} /> */}
        <div className="mt-3 flex justify-between text-[10px]">
          <span>مشتری: {settings.customer || "—"}</span>
          <span>
            تلفن: <bdi>{settings.customerPhone || "—"}</bdi>
          </span>
          <span>شماره: {settings.quoteNumber || "—"}</span>
          <span>تاریخ: {today}</span>
        </div>
      </header>
      <table
        className={`w-full table-fixed border-separate [border-spacing:5px_6px] text-[12px] leading-[14px] ${boldText ? "font-bold" : "font-normal"}`}
      >
        <colgroup>
          <col className="w-[42%]" />
          <col className="w-[14%]" />
          <col className="w-[22%]" />
          <col className="w-[22%]" />
        </colgroup>
        <thead className="[display:table-header-group]">
          <tr>
            {[
              "شرح کالا / برند",
              "تعداد",
              "قیمت واحد (تومان)",
              "مبلغ کل (تومان)",
            ].map((label) => (
              <th
                key={label}
                className="h-7 rounded-full bg-lavender px-2 py-1 align-middle text-center font-medium leading-[14px]"
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        {groupRowsByCategory(quote.enabledRows).map((section) => (
          <tbody key={section.category}>
            <tr className="break-after-avoid break-inside-avoid [page-break-after:avoid]">
              <th
                colSpan={4}
                className="h-6 rounded-full bg-lavender px-3 py-1 text-right align-middle text-[10px] font-medium leading-[14px]"
              >
                {section.label}
              </th>
            </tr>
            {section.rows.map((row, index) => (
              <QuotePrintRow
                key={row.product.id}
                row={row}
                rowNumber={section.firstRowNumber + index}
              />
            ))}
            {section.hasSubtotal && (
              <tr className="break-inside-avoid [page-break-inside:avoid]">
                <td
                  colSpan={3}
                  className="px-3 py-1 text-left align-middle text-[13px] font-semibold"
                >
                  جمع {section.label}
                </td>
                <td className="whitespace-nowrap rounded-[14px] border border-brand px-1 py-1 text-center align-middle text-[12px] font-semibold tabular-nums">
                  <span className="inline-flex items-baseline justify-center gap-1">
                    <bdi>{formatMoney(section.subtotal)}</bdi>
                    <span className="text-[8px] text-brand/65">تومان</span>
                  </span>
                </td>
              </tr>
            )}
          </tbody>
        ))}
      </table>
      <footer className="mt-4 break-inside-avoid">
        {/* خلاصه مجدد جمع بخش‌ها */}
        <div className="mt-6 space-y-2 break-inside-avoid">
          {groupRowsByCategory(quote.enabledRows)
            .filter((section) => section.hasSubtotal)
            .map((section) => (
              <div
                key={section.category}
                className="flex items-center justify-between gap-4 rounded-4xl border border-brand bg-white px-4 py-3"
              >
                <span className="text-[13px] font-bold text-brand">
                  جمع {section.label}:
                </span>

                <strong className="whitespace-nowrap rounded-full px-3 py-2 text-[12px] font-bold tabular-nums text-brand">
                  <bdi>{formatMoney(section.subtotal)}</bdi>
                  <span className="mr-1 text-[10px] font-medium">تومان</span>
                </strong>
              </div>
            ))}
        </div>
        <div className="flex justify-end pt-2">
          <div
            dir="rtl"
            className="mt-5 flex min-h-[70px] w-full items-center justify-between gap-4 rounded-full border-2 border-brand px-10 py-[8px]"
          >
            <strong className="shrink-0 text-[13px] font-bold text-brand">
              جمع کل هزینه ها:
            </strong>

            <div className="flex h-[42px]  items-center justify-center gap-2 rounded-full bg-white text-[17px] font-semibold text-brand tabular-nums">
              <bdi>{formatMoney(quote.total)}</bdi>
              <span className="text-[12px] font-medium">تومان</span>
            </div>
          </div>
        </div>
        <div className="mt-10 flex justify-around text-[10px]">
          <span>مهر و امضای فروشنده</span>
          <span>امضای خریدار</span>
        </div>
        <div
          aria-hidden="true"
          className="mt-8 border-t border-outline/30 pt-6 pb-2"
        >
          <HeroLogo className="mx-auto block h-auto w-[420px] text-brand" />
        </div>
      </footer>
    </section>
  );
}

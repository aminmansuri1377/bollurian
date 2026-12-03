import Image from "next/image";
import type { ReactNode } from "react";
import { formatMoney, formatNumber } from "@/lib/price-manager/format";
import type { QuoteSettings, QuoteSummary } from "@/lib/price-manager/types";
import { HeroLogo } from "./hero-logo";
import { QuoteMetadata } from "./quote-metadata";
import { PricingSourceNotice } from "./pricing-source-notice";

interface QuoteSheetProps {
  settings: QuoteSettings;
  quote: QuoteSummary;
  disabled: boolean;
  isPrinting: boolean;
  onPrint: () => void;
  children: ReactNode;
}

export function QuoteSheet({
  settings,
  quote,
  disabled,
  isPrinting,
  onPrint,
  children,
}: QuoteSheetProps) {
  const canPrint =
    !disabled &&
    !isPrinting &&
    quote.enabledRows.length > 0 &&
    quote.incompleteRows.length === 0;

  return (
    <section
      id="results"
      aria-label="پیش‌فاکتور بلوریان"
      className="mt-[32px] scroll-mt-5 rounded-[24px] border border-outline bg-white"
    >
      <div className="px-[82px] pt-[26px]">
        <header className="mb-[24px] flex justify-center">
          <Image
            src="/logo.png"
            alt="Bollourian Elevator — آسانسور بلوریان"
            width={240}
            height={82}
            className="h-[82px] w-[240px] object-contain"
          />
        </header>
        <QuoteMetadata settings={settings} />
        {/* <PricingSourceNotice settings={settings} /> */}
        <div className="mt-[18px]">{children}</div>
        <div className="mt-3 flex justify-start">
          <button
            type="button"
            onClick={onPrint}
            disabled={!canPrint}
            title={
              quote.incompleteRows.length
                ? "ابتدا قیمت و تعداد ردیف‌های ناقص را کامل کنید"
                : "چاپ / ذخیره به صورت PDF"
            }
            className="h-[34px] w-[145px] shrink-0 cursor-pointer rounded-full bg-linear-to-r from-brand to-brand-end text-[11px] text-white outline-none transition-shadow hover:shadow-lg hover:shadow-brand/15 focus-visible:ring-4 focus-visible:ring-brand/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isPrinting ? "آماده‌سازی…" : "خروجی PDF"}
          </button>
        </div>
        <div className="mt-[20px] flex min-h-[70px] items-center px-10 justify-between gap-4 rounded-full bg-linear-to-r from-[#082D59] via-[#174A80] to-[#245D98] py-[8px]">
          <span className="text-[13px] font-semibold text-white">
            {quote.incompleteRows.length
              ? "جمع اقلام تکمیل‌شده:"
              : "جمع کل هزینه ها:"}
          </span>

          <strong className="flex h-[42px] min-w-[245px] items-center justify-center rounded-full bg-white px-6 text-[17px] font-medium tabular-nums text-[#31577D]">
            {formatMoney(quote.total)} تومان
          </strong>
        </div>

        {quote.incompleteRows.length > 0 && (
          <p
            className="mt-4 text-[12px] leading-6 text-amber-800"
            role="status"
          >
            قیمت یا تعداد {formatNumber(quote.incompleteRows.length)} ردیف نیاز
            به تکمیل دارد. کادرهای نارنجی را بررسی کنید؛ مبلغی برای آن‌ها حدس
            زده نشده است.
          </p>
        )}
      </div>
      <footer
        aria-hidden="true"
        className="mt-[42px] rounded-b-[28px] px-[132px] pb-2"
      >
        <div className="mx-auto mb-8 h-px w-[530px] bg-linear-to-r from-transparent via-outline to-transparent" />
        <HeroLogo className="mx-auto block h-auto w-[420px] text-brand" />
      </footer>
    </section>
  );
}

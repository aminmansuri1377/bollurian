import { formatClientProductName } from "@/lib/price-manager/client-rules";
import { formatMoney, formatNumber } from "@/lib/price-manager/format";
import {
  QUOTE_ROW_HEIGHT,
  QUOTE_SUBTOTAL_HEIGHT,
} from "@/lib/price-manager/print-layout";
import type { QuoteRow } from "@/lib/price-manager/types";
import { FitOneLine } from "./fit-one-line";
import { RowNumberBadge } from "./row-number-badge";

interface QuotePrintRowProps {
  row: QuoteRow;
  rowNumber: number;
  /** Design row height, or the compressed height of a long startup section. */
  rowHeight?: number;
}

/** Design: an outlined pill per cell, no arrow; every cell is exactly one line. */
const cellClasses =
  "overflow-hidden rounded-full border border-brand align-middle text-center whitespace-nowrap leading-[14px] tabular-nums";

/** One product row. The name shrinks a little when needed, but never wraps. */
export function QuotePrintRow({ row, rowNumber, rowHeight = QUOTE_ROW_HEIGHT }: QuotePrintRowProps) {
  const { product, brand, quantity, unitPrice, total } = row;
  const displayName = formatClientProductName(product, brand);

  return (
    <tr data-quote-row={product.id} className="break-inside-avoid [page-break-inside:avoid]">
      <td className={`${cellClasses} relative p-0 text-right`} style={{ height: rowHeight }}>
        <RowNumberBadge value={rowNumber} size="print" className="absolute -top-px -right-px" />
        <div className="flex min-h-[26px] items-center py-[3px] pr-[42px] pl-2">
          <FitOneLine text={displayName} />
        </div>
      </td>
      <td className={`${cellClasses} px-1`} style={{ height: rowHeight }}>
        {/* Keep the unit, but never make it a second line below the quantity. */}
        <span className="inline-flex items-baseline justify-center gap-2 whitespace-nowrap leading-[14px]">
          <bdi>{quantity === null ? "\u2014" : formatNumber(quantity)}</bdi>
          {product.unit && <span className="text-[12px] text-brand/65">{product.unit}</span>}
        </span>
      </td>
      <td className={`${cellClasses} px-1`} style={{ height: rowHeight }}>
        {formatMoney(unitPrice)}
      </td>
      <td className={`${cellClasses} px-1`} style={{ height: rowHeight }}>
        <span className="inline-flex items-baseline justify-center gap-1 whitespace-nowrap">
          <bdi>{formatMoney(total)}</bdi>
          <span className="text-[10px] text-brand/65">تومان</span>
        </span>
      </td>
    </tr>
  );
}

/** The section total: a pill under the total column, its label ending at x = 324. */
export function SectionSubtotalRow({ label, subtotal }: { label: string; subtotal: number }) {
  return (
    <tr data-quote-section-subtotal className="break-inside-avoid [page-break-inside:avoid]">
      <td colSpan={3} className="overflow-hidden px-3 text-left align-middle text-[12px] font-bold whitespace-nowrap">
        جمع هزینه های {label}
      </td>
      <td
        className="overflow-hidden rounded-full border border-brand px-1 text-center align-middle text-[12px] font-bold whitespace-nowrap tabular-nums"
        style={{ height: QUOTE_SUBTOTAL_HEIGHT }}
      >
        <span className="inline-flex items-baseline justify-center gap-1 whitespace-nowrap">
          <bdi>{formatMoney(subtotal)}</bdi>
          <span className="text-[8px] font-normal text-brand/65">تومان</span>
        </span>
      </td>
    </tr>
  );
}

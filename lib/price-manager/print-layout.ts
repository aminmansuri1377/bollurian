import type { QuoteRow, QuoteSection, TotalCategory } from "./types";

/**
 * Geometry of one A4 sheet at 96 dpi, and the pure pagination rules that turn the
 * quote sections into sheets. Kept free of React so the PDF export uses exactly
 * the same sheet size as the preview.
 */
export const QUOTE_PAGE_WIDTH = 794;
export const QUOTE_PAGE_HEIGHT = 1123;
export const QUOTE_PAGE_PADDING = 45;
/** Width of the table inside a sheet: the same width it is measured at. */
export const QUOTE_CONTENT_WIDTH = QUOTE_PAGE_WIDTH - QUOTE_PAGE_PADDING * 2;
/** Height available between the top and bottom margins of a sheet. */
export const QUOTE_CONTENT_HEIGHT = QUOTE_PAGE_HEIGHT - QUOTE_PAGE_PADDING * 2;
/** Slack for rounding and the table's outer row spacing: never overflow a sheet. */
const PAGE_BUDGET = QUOTE_CONTENT_HEIGHT - 12;
/** `mb-5` under the page header. */
export const HEADER_GAP = 20;
/** `mt-4` above the totals / signature / logo block. */
export const FOOTER_GAP = 16;
/** Fallback height of a product row that was not measured. */
const DEFAULT_ROW_HEIGHT = 34;
/**
 * Air between two products. Every sheet gets the widest spacing its own content
 * allows, between these bounds, so no sheet ends in a band of white space.
 */
export const MIN_ROW_GAP = 6;
export const MAX_ROW_GAP = 26;
/** The horizontal `5px` half of `border-spacing`. */
export const ROW_GAP_X = 5;

/** Rows of one section that share a sheet; a section longer than a sheet is split. */
export interface QuotePageChunk {
  category: TotalCategory;
  label: string;
  rows: QuoteRow[];
  /** Row number of the first row of this chunk (numbering continues across pages). */
  firstRowNumber: number;
  /** The section title appears once, on the first chunk only. */
  showTitle: boolean;
  subtotal: number;
  /** The subtotal stays with the last row of the section. */
  showSubtotal: boolean;
}

export interface QuotePagePlan {
  chunks: QuotePageChunk[];
  /** Totals, signatures and logo: the end of the document. */
  showFooter: boolean;
  /** Whether this sheet carries the page header (logo + metadata). */
  showHeader: boolean;
  /** Maximum spacing between this sheet's product rows (MIN_ROW_GAP is always the floor). */
  maxRowGap: number;
  /** Spacing between this sheet's product rows. */
  rowGap: number;
}

/** Row heights measured on screen; the sheet that renders them is measured too. */
export interface QuoteLayoutMetrics {
  header: number;
  head: number;
  title: number;
  subtotal: number;
  footer: number;
  rows: Map<string, number>;
}

const rowHeight = (row: QuoteRow, metrics: QuoteLayoutMetrics) =>
  metrics.rows.get(row.product.id) ?? DEFAULT_ROW_HEIGHT;

/** Everything on a sheet above the table: header, its gap, and the table head. */
const sheetBase = (metrics: QuoteLayoutMetrics) =>
  metrics.header + HEADER_GAP + MIN_ROW_GAP + metrics.head + MIN_ROW_GAP;

/**
 * How many product rows fit on the first sheet of a section, at the tightest
 * spacing, including the section title and (when it is the last row) the subtotal.
 */
function firstSheetRows(section: QuoteSection, metrics: QuoteLayoutMetrics): number {
  const total = section.rows.length;
  const available = PAGE_BUDGET - sheetBase(metrics) - metrics.title - MIN_ROW_GAP;
  let height = 0;
  let end = 0;

  while (end < total) {
    const isLast = end === total - 1;
    const cost =
      rowHeight(section.rows[end], metrics) +
      MIN_ROW_GAP +
      (isLast && section.hasSubtotal ? metrics.subtotal + MIN_ROW_GAP : 0);
    if (end > 0 && height + cost > available) break;
    height += cost;
    end += 1;
  }

  return Math.max(1, end);
}

/** Height of one chunk on its own sheet, at the tightest spacing. */
function chunkHeight(chunk: QuotePageChunk, metrics: QuoteLayoutMetrics): number {
  let height = sheetBase(metrics);
  if (chunk.showTitle) height += metrics.title + MIN_ROW_GAP;
  for (const row of chunk.rows) height += rowHeight(row, metrics) + MIN_ROW_GAP;
  if (chunk.showSubtotal) height += metrics.subtotal + MIN_ROW_GAP;
  return height;
}

/**
 * Split one section over as few sheets as possible, with the rows spread evenly:
 * even rows on every sheet instead of a packed first sheet and a thin last one.
 */
function sectionChunks(section: QuoteSection, metrics: QuoteLayoutMetrics): QuotePageChunk[] {
  const total = section.rows.length;
  if (!total) return [];

  const chunksFrom = (sizes: number[]): QuotePageChunk[] => {
    const chunks: QuotePageChunk[] = [];
    let start = 0;
    sizes.forEach((size, index) => {
      chunks.push({
        category: section.category,
        label: section.label,
        rows: section.rows.slice(start, start + size),
        firstRowNumber: section.firstRowNumber + start,
        showTitle: index === 0,
        subtotal: section.subtotal,
        showSubtotal: index === sizes.length - 1 && section.hasSubtotal,
      });
      start += size;
    });
    return chunks;
  };

  const perSheet = firstSheetRows(section, metrics);
  const sheetCount = Math.ceil(total / perSheet);

  // Evenly spread rows over the sheets the section needs.
  const even = Math.ceil(total / sheetCount);
  const sizes = Array.from({ length: sheetCount }, (_, index) =>
    Math.min(even, total - index * even),
  ).filter((size) => size > 0);
  const evenChunks = chunksFrom(sizes);
  if (evenChunks.every((chunk) => chunkHeight(chunk, metrics) <= PAGE_BUDGET)) {
    return evenChunks;
  }

  // A row too tall for the even split: keep the packed sheets instead.
  const packed: QuotePageChunk[] = [];
  let index = 0;
  while (index < total) {
    let end = index;
    let height = 0;
    const first = index === 0;
    const available = PAGE_BUDGET - sheetBase(metrics) - (first ? metrics.title + MIN_ROW_GAP : 0);
    while (end < total) {
      const isLast = end === total - 1;
      const cost =
        rowHeight(section.rows[end], metrics) +
        MIN_ROW_GAP +
        (isLast && section.hasSubtotal ? metrics.subtotal + MIN_ROW_GAP : 0);
      if (end > index && height + cost > available) break;
      height += cost;
      end += 1;
    }
    packed.push({
      category: section.category,
      label: section.label,
      rows: section.rows.slice(index, end),
      firstRowNumber: section.firstRowNumber + index,
      showTitle: index === 0,
      subtotal: section.subtotal,
      showSubtotal: end === total && section.hasSubtotal,
    });
    index = end;
  }

  return packed;
}

/** Fixed content height of a sheet, and the number of gaps that fill the rest. */
function shareGaps(plan: QuotePagePlan, metrics: QuoteLayoutMetrics): { fixed: number; gaps: number } {
  // The header only occupies space when this sheet actually renders it.
  let fixed = plan.showHeader
    ? metrics.header + HEADER_GAP + MIN_ROW_GAP + metrics.head + MIN_ROW_GAP
    : MIN_ROW_GAP + metrics.head + MIN_ROW_GAP;
  let gaps = 2; // The table head's own top and bottom spacing.
  for (const chunk of plan.chunks) {
    if (chunk.showTitle) {
      fixed += metrics.title;
      gaps += 1;
    }
    for (const row of chunk.rows) {
      fixed += rowHeight(row, metrics);
      gaps += 1;
    }
    if (chunk.showSubtotal) {
      fixed += metrics.subtotal;
      gaps += 1;
    }
  }
  if (plan.showFooter) fixed += FOOTER_GAP + metrics.footer;
  return { fixed, gaps };
}

/** The widest row spacing that still keeps this sheet's content on the sheet. */
function fittedRowGap(plan: QuotePagePlan, metrics: QuoteLayoutMetrics): number {
  if (!plan.chunks.length) return MIN_ROW_GAP;
  const { fixed, gaps } = shareGaps(plan, metrics);
  if (gaps <= 0) return MIN_ROW_GAP;
  const gap = Math.floor((PAGE_BUDGET - fixed) / gaps);
  return Math.max(MIN_ROW_GAP, Math.min(plan.maxRowGap, gap));
}

/**
 * One sheet per section: mechanic alone on sheet 1, startup on the next sheet(s),
 * rail after it, and the totals at the end. A section that is taller than a sheet
 * continues on a new sheet, repeating only the table head, and its subtotal stays
 * next to its last row. Every sheet carries the header, and its products are
 * spaced out as far as the sheet allows.
 */
export function computeQuotePages(
  sections: QuoteSection[],
  metrics: QuoteLayoutMetrics,
): QuotePagePlan[] {
  const pages: QuotePagePlan[] = [];

  for (const section of sections) {
    for (const chunk of sectionChunks(section, metrics)) {
      pages.push({ chunks: [chunk], showFooter: false, showHeader: true, maxRowGap: MAX_ROW_GAP, rowGap: MIN_ROW_GAP });
    }
  }

  if (!pages.length) {
    pages.push({ chunks: [], showFooter: true, showHeader: true, maxRowGap: MAX_ROW_GAP, rowGap: MIN_ROW_GAP });
  }

  // Single mechanic package: keep the rows tight (no filler gap) so the grand total lands on the same sheet.
  if (sections.length === 1 && sections[0].category === "mechanic") {
    for (const page of pages) page.maxRowGap = MIN_ROW_GAP;
  }
  // Semi-auto startup packages: keep the last (startup) sheet tight so the grand total lands on it.
  const isStartupPackage =
    (sections.length === 1 && sections[0].category === "startup") ||
    (sections.length === 2 && sections[0].category === "mechanic" && sections[1].category === "startup");
  if (isStartupPackage && pages.length) {
    pages[pages.length - 1].maxRowGap = MIN_ROW_GAP;
  }

  // Drop the header on the last sheet so the grand total fits without an extra page:
  // - a lone startup (installation) quote;
  // - mechanical + startup packages (mech-auto / mech-semi).
  const isMechStartup =
    sections.length === 2 &&
    sections[0].category === "mechanic" &&
    sections[1].category === "startup";
  const isLoneStartup = sections.length === 1 && sections[0].category === "startup";
  if (isLoneStartup || isMechStartup) {
    pages[pages.length - 1].showHeader = false;
  }

  // The totals stay with the last section when they fit; otherwise they get a sheet.
  const footerBudget =
    sections.length === 1 && sections[0].category === "mechanic"
      ? QUOTE_CONTENT_HEIGHT
      : PAGE_BUDGET;
  const tryAttachFooter = (target: QuotePagePlan, budget = footerBudget): boolean => {
    const withFooter: QuotePagePlan = { ...target, showFooter: true };
    const { fixed, gaps } = shareGaps(withFooter, metrics);
    if (target.chunks.length === 0 || fixed + gaps * MIN_ROW_GAP <= budget) {
      target.showFooter = true;
      return true;
    }
    return false;
  };

  const last = pages[pages.length - 1];
  // Single mechanic / startup packages: the grand total must share the last sheet.
  if (
    (sections.length === 1 && sections[0].category === "mechanic") ||
    (sections.length === 1 && sections[0].category === "startup") ||
    (sections.length === 2 && sections[0].category === "mechanic" && sections[1].category === "startup")
  ) {
    last.showFooter = true;
  } else if (!tryAttachFooter(last)) {
    // Special packages: try to free room on the last sheet by moving its leading
    // rows onto the previous startup sheet (never across section boundaries).
    const special =
      (sections.length === 1 && sections[0].category === "startup") ||
      (sections.length === 2 && sections[0].category === "mechanic" && sections[1].category === "startup");
    if (special && pages.length >= 2) {
      const prevPage = pages[pages.length - 2];
      const lastPage = pages[pages.length - 1];
      const prevChunk = prevPage.chunks[0];
      const lastChunk = lastPage.chunks[0];
      if (
        prevChunk &&
        lastChunk &&
        prevChunk.category === "startup" &&
        lastChunk.category === "startup"
      ) {
        while (lastChunk.rows.length > 1 && !tryAttachFooter(lastPage)) {
          const moved = lastChunk.rows.shift()!;
          prevChunk.rows.push(moved);
          lastChunk.firstRowNumber += 1;
          // Re-check the previous sheet still fits its own content.
          const { fixed: pf, gaps: pg } = shareGaps(prevPage, metrics);
          if (pf + pg * MIN_ROW_GAP > PAGE_BUDGET) {
            // Undo the move; cannot free more room this way.
            lastChunk.rows.unshift(moved);
            prevChunk.rows.pop();
            lastChunk.firstRowNumber -= 1;
            break;
          }
        }
      }
    }
    if (!last.showFooter && !tryAttachFooter(pages[pages.length - 1])) {
      pages.push({ chunks: [], showFooter: true, showHeader: true, maxRowGap: MAX_ROW_GAP, rowGap: MIN_ROW_GAP });
    }
  }

  return pages.map((plan) => ({ ...plan, rowGap: fittedRowGap(plan, metrics) }));
}

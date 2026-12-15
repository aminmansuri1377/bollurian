import type { QuoteRow, QuoteSection, TotalCategory } from "./types";

/**
 * Geometry of one A4 sheet at 96 dpi and the pure pagination rules that turn the
 * quote sections into sheets. No React here, so the preview, the browser print
 * and the PDF export all use the same sheets.
 *
 * Every number comes from the client's design: 2380 px wide scans of a 794 px
 * sheet, measured block by block and divided by 3.
 */
export const QUOTE_PAGE_WIDTH = 794;
export const QUOTE_PAGE_HEIGHT = 1123;
/** Left and right margin of the content box (45.5 in the design). */
export const QUOTE_PAGE_PADDING = 45;
export const QUOTE_CONTENT_WIDTH = QUOTE_PAGE_WIDTH - QUOTE_PAGE_PADDING * 2;

/** Table columns, right to left: description, quantity, unit price, total. */
export const QUOTE_COLUMNS = [
  { key: "description", width: 289 },
  { key: "quantity", width: 127 },
  { key: "unitPrice", width: 127 },
  { key: "total", width: 127 },
] as const;
export const QUOTE_COLUMN_GAP = 11;
/** Columns plus the five column gaps (two outer ones sit outside the content box). */
export const QUOTE_TABLE_WIDTH = 289 + 127 * 3 + QUOTE_COLUMN_GAP * 5;

/* Vertical rhythm, in CSS px from the top of the sheet. */
export const QUOTE_LOGO_TOP = 55.5;
export const QUOTE_LOGO_WIDTH = 198;
export const QUOTE_LOGO_HEIGHT = 66;
/** Space between the top logo and the table head (or the info block). */
export const QUOTE_LOGO_GAP = 32;
export const QUOTE_FIELDS_ROW_HEIGHT = 36.5;
export const QUOTE_FIELDS_ROW_GAP = 17;
export const QUOTE_FIELDS_COLUMN_GAP = 11;
/** The info block mirrors the table columns: 289 wide on the right, 403 on the left. */
export const QUOTE_FIELDS_RIGHT_WIDTH = 289;
export const QUOTE_FIELDS_LEFT_WIDTH =
  QUOTE_CONTENT_WIDTH - QUOTE_FIELDS_RIGHT_WIDTH - QUOTE_FIELDS_COLUMN_GAP;
export const QUOTE_FIELDS_LABEL_WIDTH = 126;
export const QUOTE_FIELDS_HEIGHT = QUOTE_FIELDS_ROW_HEIGHT * 2 + QUOTE_FIELDS_ROW_GAP;
/** Space between the info block and the table head. */
export const QUOTE_FIELDS_GAP = 17;
export const QUOTE_HEAD_HEIGHT = 36.5;
/** Space between the table head and the section title bar. */
export const QUOTE_HEAD_GAP = 11;
export const QUOTE_TITLE_HEIGHT = 36.5;
/** Extra air under the section title bar, on top of the row gap. */
export const QUOTE_TITLE_AIR = 10.4;
export const QUOTE_ROW_HEIGHT = 34.7;
export const QUOTE_ROW_GAP = 10.6;
export const QUOTE_ROW_PITCH = QUOTE_ROW_HEIGHT + QUOTE_ROW_GAP;
/** A long section may compress its rows to keep them on two sheets. */
export const QUOTE_ROW_MIN_HEIGHT = 28;
export const QUOTE_ROW_MIN_GAP = 5;
/** Smallest step of that compression, in px. */
export const QUOTE_COMPRESSION_STEP = 0.25;
export const QUOTE_SUBTOTAL_HEIGHT = 35;
/** A full page ends here; the sheet itself is 1123 px tall. */
export const QUOTE_CONTENT_BOTTOM = 1064;

/* Totals block: pills + grand total. */
export const QUOTE_TOTALS_GAP = 64;
export const QUOTE_TOTALS_MIN_GAP = 24;
/** The totals may come even closer to the last row when they must leave room for the bottom logo. */
export const QUOTE_TOTALS_TIGHT_GAP = 8;
export const QUOTE_PILL_HEIGHT = 36;
export const QUOTE_PILL_GAP = 6;
export const QUOTE_GRAND_HEIGHT = 50;
export const QUOTE_GRAND_GAP = 11;
export const QUOTE_TOTALS_HEIGHT = QUOTE_PILL_HEIGHT + QUOTE_GRAND_GAP + QUOTE_GRAND_HEIGHT;

/* Bottom logo and the fading rule under it: anchored to the page bottom. */
export const QUOTE_BOTTOM_LOGO_TOP = 979;
export const QUOTE_BOTTOM_LOGO_WIDTH = 169;
export const QUOTE_BOTTOM_LOGO_HEIGHT = 66;
export const QUOTE_BOTTOM_LOGO_MIN_SCALE = 0.5;
/** Air between the last block and the bottom logo. */
export const QUOTE_BOTTOM_LOGO_CLEARANCE = 12;
export const QUOTE_BOTTOM_LOGO_BOTTOM = QUOTE_BOTTOM_LOGO_TOP + QUOTE_BOTTOM_LOGO_HEIGHT;
export const QUOTE_RULE_TOP = 1051;
export const QUOTE_RULE_WIDTH = 531;
export const QUOTE_SIGNATURE_GAP = 18;
export const QUOTE_SIGNATURE_HEIGHT = 20;

/** The starting pill row: mechanic, rail, startup (right to left). */
const PILL_ORDER: TotalCategory[] = ["mechanic", "rail", "startup"];

/** Rows of one section that share a sheet; a section longer than a sheet is split. */
export interface QuotePageChunk {
  category: TotalCategory;
  label: string;
  rows: QuoteRow[];
  /** Row number of the first row of this chunk (numbering continues across pages). */
  firstRowNumber: number;
  /** The section title bar: repeated on every page of its section. */
  showTitle: boolean;
  subtotal: number;
  /** The subtotal stays with the last row of the section. */
  showSubtotal: boolean;
  /** Height of one row of this chunk; the design height unless it is compressed. */
  rowHeight: number;
  /** Space between the rows of this chunk (the table's border-spacing). */
  rowGap: number;
}

export interface QuotePagePlan {
  chunks: QuotePageChunk[];
  /** Page 1: the customer line and the four-field info block. */
  showFields: boolean;
  /** Bottom logo + fading rule. */
  showLogo: boolean;
  /** 1 = full size; smaller when the logo must give room to the totals. */
  logoScale: number;
  /** Pills + grand total. */
  showTotals: boolean;
  showSignature: boolean;
  /** Space between the last subtotal (or row) and the totals block. */
  totalsGap: number;
}

/** Row heights measured on screen, plus a measured row gap. Text never wraps now. */
export interface QuoteLayoutMetrics {
  rows: Map<string, number>;
  /** Measured vertical row spacing; the sheet's border-spacing can round differently. */
  rowGap?: number;
}

const gapOf = (metrics: QuoteLayoutMetrics): number => metrics.rowGap ?? QUOTE_ROW_GAP;

/** Where the table head starts, and where its first product row starts. */
export function quoteHeadTop(withFields: boolean): number {
  return (
    QUOTE_LOGO_TOP +
    QUOTE_LOGO_HEIGHT +
    QUOTE_LOGO_GAP +
    (withFields ? QUOTE_FIELDS_HEIGHT + QUOTE_FIELDS_GAP : 0)
  );
}

export function quoteRowsTop(withFields: boolean): number {
  return (
    quoteHeadTop(withFields) +
    QUOTE_HEAD_HEIGHT +
    QUOTE_HEAD_GAP +
    QUOTE_TITLE_HEIGHT +
    QUOTE_TITLE_AIR +
    QUOTE_ROW_GAP
  );
}

/** Where the totals block starts on a sheet that holds no rows. */
export const QUOTE_ROWS_GAP_UNDER_TITLE =
  quoteRowsTop(false) - (QUOTE_LOGO_TOP + QUOTE_LOGO_HEIGHT + QUOTE_LOGO_GAP);

/** Sections that the pills show, right to left: mechanic, rail, startup. */
export function getTotalPills(sections: QuoteSection[]): QuoteSection[] {
  return PILL_ORDER.flatMap((category) => sections.filter((section) => section.category === category));
}

/*
 * One-line product names: a name that does not fit its pill shrinks its own font,
 * never the column, and never wraps. The margin keeps a hair of room for the PDF
 * render, which can measure the same text a little wider than the screen does.
 */
export const QUOTE_FIT_STEP = 0.25;
export const QUOTE_FIT_SAFETY = 0.04;
export const QUOTE_NAME_MIN_FONT = 9;

/** Does `textWidth` fit `available` with the safety margin? */
export function fitsOneLine(
  textWidth: number,
  available: number,
  safety: number = QUOTE_FIT_SAFETY,
): boolean {
  return available > 0 && textWidth <= available * (1 - safety);
}

/** The next smaller font size to try, or null when the name already fits. */
export function nextFontSize(
  textWidth: number,
  available: number,
  current: number,
  min: number = QUOTE_NAME_MIN_FONT,
  step: number = QUOTE_FIT_STEP,
  safety: number = QUOTE_FIT_SAFETY,
): number | null {
  if (fitsOneLine(textWidth, available, safety) || current <= min) return null;
  return divider(Math.max(min, current - step));
}

/** One section on a sheet: its rows' heights and the gap between them. */
interface SectionBox {
  heights: number[];
  rowHeight: number;
  gap: number;
}

const divider = (value: number): number => Math.round(value * 100) / 100;

/**
 * Metrics of one section. Mechanic and rail keep the measured design numbers; the
 * startup section may be compressed by `step` px so it never needs more than two sheets.
 */
function sectionBox(
  section: QuoteSection,
  metrics: QuoteLayoutMetrics,
  designGap: number,
  step: number,
): SectionBox {
  if (!step || section.category !== "startup") {
    return {
      heights: section.rows.map((row) => Math.max(QUOTE_ROW_HEIGHT, metrics.rows.get(row.product.id) ?? QUOTE_ROW_HEIGHT)),
      rowHeight: QUOTE_ROW_HEIGHT,
      gap: designGap,
    };
  }
  const rowHeight = divider(Math.max(QUOTE_ROW_MIN_HEIGHT, QUOTE_ROW_HEIGHT - step));
  const gap = divider(Math.max(QUOTE_ROW_MIN_GAP, designGap - step));
  return {
    heights: section.rows.map(() => rowHeight),
    rowHeight,
    gap,
  };
}

/** A single row with no subtotal (the all-steel cabin) never starts a new sheet. */
const TRAILER_ROWS = 3;

interface Draft {
  chunks: QuotePageChunk[];
  showFields: boolean;
  rows: number;
  /** y of the next product row. */
  next: number;
  /** Bottom y of the last placed block (row or subtotal). */
  bottom: number;
}

const newDraft = (showFields: boolean): Draft => ({
  chunks: [],
  showFields,
  rows: 0,
  next: quoteRowsTop(showFields),
  bottom: quoteRowsTop(showFields),
});

/** Rows that fit between `start` and `limit`, without any trailing block. */
function fitRows(start: number, heights: number[], limit: number, gap: number): number {
  let y = start;
  let count = 0;
  for (const height of heights) {
    if (y + height > limit) break;
    count += 1;
    y += height + gap;
  }
  return count;
}

/** Rows that fit on a sheet that also carries the section subtotal. */
function fitRowsWithSubtotal(
  start: number,
  heights: number[],
  limit: number,
  gap: number,
): number {
  let y = start;
  let best = 0;
  for (let index = 0; index < heights.length; index += 1) {
    const bottom = y + heights[index];
    if (bottom + gap + QUOTE_SUBTOTAL_HEIGHT <= limit) best = index + 1;
    if (bottom > limit) break;
    y = bottom + gap;
  }
  return best;
}

/** Place `count` rows of a section on the page, and optionally its subtotal. */
function pushChunk(
  draft: Draft,
  section: QuoteSection,
  box: SectionBox,
  start: number,
  count: number,
  showSubtotal: boolean,
): void {
  draft.chunks.push({
    category: section.category,
    label: section.label,
    rows: section.rows.slice(start, start + count),
    firstRowNumber: section.firstRowNumber + start,
    showTitle: true,
    subtotal: section.subtotal,
    showSubtotal,
    rowHeight: box.rowHeight,
    rowGap: box.gap,
  });
  for (let index = start; index < start + count; index += 1) {
    draft.bottom = draft.next + box.heights[index];
    draft.next = draft.bottom + box.gap;
  }
  draft.rows += count;
  if (showSubtotal) {
    draft.bottom += box.gap + QUOTE_SUBTOTAL_HEIGHT;
    draft.next = draft.bottom + box.gap + QUOTE_TITLE_HEIGHT + QUOTE_TITLE_AIR + box.gap;
  }
}

/** Bottom of a trailer chunk: its title bar and its rows, after the page's last block. */
function trailerBottom(draft: Draft, heights: number[], gap: number): number {
  const start = draft.bottom + gap + QUOTE_TITLE_HEIGHT + QUOTE_TITLE_AIR + gap;
  let y = start;
  let bottom = start;
  for (const height of heights) {
    bottom = y + height;
    y = bottom + gap;
  }
  return bottom;
}

/** Start the next chunk on a page that already holds content without a subtotal. */
const beginChunk = (draft: Draft, gap: number): void => {
  draft.next += QUOTE_TITLE_HEIGHT + QUOTE_TITLE_AIR + gap;
};

interface Pagination {
  pages: QuotePagePlan[];
  drafts: Draft[];
}

interface Rules {
  designGap: number;
  hasTotals: boolean;
  /** Room the last sheet must leave under its rows for the totals and the bottom logo. */
  totalsReserve: number;
  lastLimit: number;
}

/** Split the sections into sheets with the given startup compression step. */
function paginate(
  sections: QuoteSection[],
  metrics: QuoteLayoutMetrics,
  rules: Rules,
  step: number,
): Pagination {
  const drafts: Draft[] = [];
  let draft = newDraft(true);

  for (let index = 0; index < sections.length; index += 1) {
    const section = sections[index];
    const box = sectionBox(section, metrics, rules.designGap, step);
    const isLastSection = index === sections.length - 1;
    // The sheet that closes a section keeps the bottom logo; the last section leaves
    // room for the totals instead. Only the rows of that closing sheet see the limit.
    const limit = isLastSection
      ? rules.lastLimit
      : Math.min(QUOTE_CONTENT_BOTTOM, QUOTE_BOTTOM_LOGO_TOP - QUOTE_BOTTOM_LOGO_CLEARANCE);
    const trailer = !section.hasSubtotal && section.rows.length <= TRAILER_ROWS;

    // A small section without a subtotal continues the open page when it fits there.
    if (draft.chunks.length > 0) {
      if (trailer && trailerBottom(draft, box.heights, box.gap) <= limit) {
        beginChunk(draft, box.gap);
        pushChunk(draft, section, box, 0, box.heights.length, false);
        continue;
      }
      drafts.push(draft);
      draft = newDraft(false);
    }

    let offset = 0;
    while (offset < section.rows.length) {
      const rest = box.heights.slice(offset);
      const remaining = section.rows.length - offset;
      // Pages are filled from the top: rows are packed, never spread to even out.
      const plain = fitRows(draft.next, rest, QUOTE_CONTENT_BOTTOM, box.gap);
      const withTail = section.hasSubtotal
        ? fitRowsWithSubtotal(draft.next, rest, limit, box.gap)
        : fitRows(draft.next, rest, limit, box.gap);

      if (remaining <= withTail) {
        pushChunk(draft, section, box, offset, remaining, section.hasSubtotal);
        offset += remaining;
      } else {
        const count = Math.max(1, Math.min(remaining - 1, Math.max(plain, 1)));
        pushChunk(draft, section, box, offset, count, false);
        offset += count;
      }

      if (offset < section.rows.length) {
        drafts.push(draft);
        draft = newDraft(false);
      }
    }
  }

  // The last page is still open: close it.
  drafts.push(draft);

  const pages: QuotePagePlan[] = drafts.map((page) => ({
    chunks: page.chunks,
    showFields: page.showFields,
    showLogo: false,
    logoScale: 1,
    showTotals: false,
    showSignature: false,
    totalsGap: QUOTE_TOTALS_GAP,
  }));

  return { pages, drafts };
}

const pagesOfCategory = (pagination: Pagination, category: TotalCategory): number =>
  pagination.drafts.filter((draft) => draft.chunks.some((chunk) => chunk.category === category))
    .length;

/** The compression step to use for the startup section, and the sheets it produced. */
interface StartupFit {
  step: number;
  pagination: Pagination;
}

/**
 * The startup section must stay on at most two sheets, in every package and for
 * every stop count. Rows are first packed at the design spacing; when that needs a
 * third sheet, one row height and one gap (smaller by the same step) are used on
 * both sheets, down to 28 px rows and a 5 px gap. Least compression wins.
 */
function fitStartup(
  sections: QuoteSection[],
  metrics: QuoteLayoutMetrics,
  rules: Rules,
): StartupFit {
  const design = paginate(sections, metrics, rules, 0);
  const needsStartup = sections.some(
    (section) => section.category === "startup" && section.rows.length > 0,
  );
  if (!needsStartup || pagesOfCategory(design, "startup") <= 2) {
    return { step: 0, pagination: design };
  }

  let best: StartupFit = { step: 0, pagination: design };
  const maxStep = QUOTE_ROW_HEIGHT - QUOTE_ROW_MIN_HEIGHT;
  for (let step = QUOTE_COMPRESSION_STEP; step <= maxStep + 1e-9; step += QUOTE_COMPRESSION_STEP) {
    const pagination = paginate(sections, metrics, rules, divider(step));
    best = { step: divider(step), pagination };
    if (pagesOfCategory(pagination, "startup") <= 2) break;
  }
  return best;
}

/**
 * Split the sections into A4 sheets.
 *
 * - One section starts on a new sheet, and its title bar repeats on every sheet
 *   of that section. Rows are packed from the top, never stretched.
 * - Pages before the totals keep the bottom logo when the content ends above it.
 * - Any quote with totals (two sections or more, every "صفر تا صد" package included):
 *   the totals sit under the last subtotal and the bottom logo with its fading rule
 *   stays under them, as on every other sheet. The totals first move closer to the
 *   last row, then the logo shrinks down to 50%, and only then is a sheet added.
 * - `mechanic + startup` follows the same rule; its last sheet is usually roomy.
 * - One section alone: the subtotal is the only total, and the last sheet carries
 *   the bottom logo when its content fits.
 */
export function computeQuotePages(
  sections: QuoteSection[],
  metrics: QuoteLayoutMetrics,
): QuotePagePlan[] {
  const hasTotals = sections.length > 1;
  /** Every totals sheet also carries the bottom logo and its fading rule, like the other sheets. */
  const totalsWithLogo = hasTotals;
  /** Space the totals and the bottom logo need under the last row of the last sheet. */
  const logoReserve = QUOTE_TOTALS_TIGHT_GAP + QUOTE_TOTALS_HEIGHT;
  const totalsReserve = hasTotals ? QUOTE_TOTALS_MIN_GAP + QUOTE_TOTALS_HEIGHT : 0;
  const rules = (lastLimit: number): Rules => ({
    designGap: gapOf(metrics),
    hasTotals,
    totalsReserve,
    lastLimit,
  });
  const paginateWith = (lastLimit: number): Pagination =>
    fitStartup(sections, metrics, rules(lastLimit)).pagination;

  // The roomy last sheet first; when the totals and the logo do not fit under its
  // rows, the last sheet leaves more room (one or two rows move to a new sheet).
  const roomyLimit = hasTotals ? QUOTE_CONTENT_BOTTOM - totalsReserve : QUOTE_CONTENT_BOTTOM;
  let { pages, drafts } = paginateWith(roomyLimit);
  let lastPage = pages[pages.length - 1];
  let lastBottom = drafts[drafts.length - 1].bottom;

  /** The floor the totals must never cross: the top of the smallest allowed bottom logo. */
  const logoFloor = QUOTE_BOTTOM_LOGO_BOTTOM - QUOTE_BOTTOM_LOGO_CLEARANCE - QUOTE_BOTTOM_LOGO_HEIGHT * QUOTE_BOTTOM_LOGO_MIN_SCALE;
  const totalsBottom = (gap: number) => lastBottom + gap + QUOTE_TOTALS_HEIGHT;
  const withLogoRoom = (gap: number) => totalsBottom(gap) <= logoFloor;

  if (hasTotals && !withLogoRoom(QUOTE_TOTALS_TIGHT_GAP)) {
    // Not enough room under the rows: the last sheet keeps one (or two) more rows for a new
    // sheet, so the totals and a 50 % logo fit above the fading rule.
    for (let spare = 0; spare < 4 && !withLogoRoom(QUOTE_TOTALS_TIGHT_GAP); spare += 1) {
      const moved = paginateWith(logoFloor - logoReserve - spare * QUOTE_ROW_PITCH);
      const movedBottom = moved.drafts[moved.drafts.length - 1].bottom;
      // Only a sheet that actually lost rows is worth keeping.
      if (movedBottom >= lastBottom - 0.5) break;
      pages = moved.pages;
      drafts = moved.drafts;
      lastPage = pages[pages.length - 1];
      lastBottom = movedBottom;
    }
  }

  if (hasTotals) {
    const fitTotals = (gap: number): { gap: number; scale: number } | null => {
      const bottom = totalsBottom(gap);
      if (bottom > logoFloor) return null;
      const scale = Math.max(QUOTE_BOTTOM_LOGO_MIN_SCALE, Math.min(1, (logoFloor - bottom) / QUOTE_BOTTOM_LOGO_HEIGHT + QUOTE_BOTTOM_LOGO_MIN_SCALE));
      return { gap, scale };
    };

    // The designed gap first; then closer, down to the tight gap, before the logo shrinks.
    const fitted =
      fitTotals(QUOTE_TOTALS_GAP) ??
      fitTotals(QUOTE_TOTALS_MIN_GAP) ??
      fitTotals(QUOTE_TOTALS_TIGHT_GAP);
    if (fitted) {
      lastPage.showTotals = true;
      lastPage.totalsGap = fitted.gap;
      lastPage.showLogo = totalsWithLogo;
      lastPage.logoScale = fitted.scale;
    } else {
      // Last resort: the totals get their own sheet instead of moving any row.
      pages.push({
        chunks: [],
        showFields: false,
        showLogo: totalsWithLogo,
        logoScale: 1,
        showTotals: true,
        showSignature: false,
        totalsGap: QUOTE_TOTALS_GAP,
      });
    }
  }

  // Every section end page keeps the bottom logo when its content ends above it.
  const totalsPage = pages[pages.length - 1].showTotals ? pages[pages.length - 1] : null;
  pages.forEach((page, index) => {
    if (!page.chunks.length) return;
    const next = pages[index + 1];
    const endsSection =
      !next || next.chunks[0]?.category !== page.chunks[page.chunks.length - 1].category;
    if (!endsSection) return;
    const bottom = drafts[index].bottom;
    if (page === totalsPage) return;
    if (bottom <= QUOTE_BOTTOM_LOGO_TOP - QUOTE_BOTTOM_LOGO_CLEARANCE) {
      page.showLogo = true;
      page.logoScale = 1;
    }
  });

  // The signature block belongs under the totals, and never moves a designed block.
  const totalsPagePlan = pages[pages.length - 1];
  if (totalsPagePlan.showTotals) {
    const bottom = totalsPagePlan === lastPage
      ? lastBottom + totalsPagePlan.totalsGap + QUOTE_TOTALS_HEIGHT
      : quoteRowsTop(false) + QUOTE_TOTALS_HEIGHT;
    const logoTop = QUOTE_BOTTOM_LOGO_BOTTOM - QUOTE_BOTTOM_LOGO_HEIGHT * totalsPagePlan.logoScale;
    const limit = totalsPagePlan.showLogo ? Math.min(QUOTE_CONTENT_BOTTOM, logoTop - 8) : QUOTE_CONTENT_BOTTOM;
    totalsPagePlan.showSignature =
      bottom + QUOTE_SIGNATURE_GAP + QUOTE_SIGNATURE_HEIGHT <= limit;
  }

  return pages;
}

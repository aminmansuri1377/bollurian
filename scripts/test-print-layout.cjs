/*
 * Pagination tests for the printed quote. Pure functions only: synthetic rows and
 * synthetic section names, so the sheet rules are checked without a browser.
 * TypeScript is loaded the same way scripts/test-pricing.cjs loads it.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bollurian-layout-"));
fs.mkdirSync(path.join(temp, "lib/price-manager"), { recursive: true });
for (const name of fs.readdirSync(path.join(root, "lib/price-manager"))) {
  if (!name.endsWith(".ts")) continue;
  const file = path.join(root, "lib/price-manager", name);
  const compiled = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  fs.writeFileSync(
    path.join(temp, "lib/price-manager", name.replace(/\.ts$/, ".js")),
    compiled.outputText,
  );
}
const layout = require(path.join(temp, "lib/price-manager", "print-layout.js"));

const metrics = { rows: new Map() };

/** A section with `count` synthetic rows; the cabin is the single row without a subtotal. */
function section(category, label, count, firstRowNumber, hasSubtotal = count > 1) {
  return {
    category,
    label,
    firstRowNumber,
    subtotal: 1000,
    hasSubtotal,
    rows: Array.from({ length: count }, (_, index) => ({
      product: { id: `${category}-${index + 1}` },
      quantity: 1,
      unitPrice: 100,
      total: 100,
      enabled: true,
      brand: "",
    })),
  };
}

const fullAuto = () => [
  section("mechanic", "مکانیک", 11, 1),
  section("startup", "راه‌اندازی", 37, 12),
  section("rail", "ریل", 9, 49),
  section("cabin", "کابین", 1, 58, false),
];

const fullSemi = () => [
  section("mechanic", "مکانیک", 11, 1),
  section("startup", "راه‌اندازی", 40, 12),
  section("rail", "ریل", 9, 52),
  section("cabin", "کابین", 1, 61, false),
];

const pagesFor = (sections) => layout.computeQuotePages(sections, metrics);
const startupPages = (pages) => pages.filter((page) => page.chunks.some((chunk) => chunk.category === "startup"));
const startupRows = (page) => page.chunks.filter((chunk) => chunk.category === "startup").reduce((sum, chunk) => sum + chunk.rows.length, 0);
/** Every sheet ends at or above the content bottom limit. */
function assertInsideSheets(pages) {
  for (const page of pages) {
    for (const chunk of page.chunks) {
      const count = chunk.rows.length;
      const top = layout.quoteRowsTop(page.showFields);
      const bottom = top + count * (chunk.rowHeight + chunk.rowGap) - chunk.rowGap;
      assert.ok(bottom <= layout.QUOTE_CONTENT_BOTTOM + 0.5, `chunk of ${count} rows ends at ${bottom}`);
    }
  }
}

test("sheet geometry keeps the measured design positions", () => {
  assert.equal(layout.QUOTE_PAGE_WIDTH, 794);
  assert.equal(layout.QUOTE_PAGE_HEIGHT, 1123);
  assert.equal(layout.QUOTE_CONTENT_WIDTH, 704);
  assert.ok(Math.abs(layout.quoteHeadTop(false) - 153.5) <= 3, "table head at y 153.5");
  assert.ok(Math.abs(layout.quoteHeadTop(true) - 260.5) <= 3, "head below the info block");
  assert.ok(Math.abs(layout.quoteRowsTop(false) - 258.5) <= 3, "first row at y 258.5");
  assert.ok(Math.abs(layout.QUOTE_ROW_PITCH - 45.3) <= 1, "row pitch 45.3");
  assert.equal(layout.QUOTE_COLUMNS.length, 4);
  assert.equal(
    layout.QUOTE_COLUMNS.reduce((sum, column) => sum + column.width, 0),
    670,
  );
});

test("a name that does not fit shrinks its font and never wraps", () => {
  const available = 239;
  assert.equal(layout.nextFontSize(90, available, 12), null, "a short name keeps the design size");
  assert.ok(layout.fitsOneLine(229, available), "4 % of the width may stay empty");
  assert.ok(!layout.fitsOneLine(230, available), "a name 96 % as wide as the box is too wide");
  assert.equal(layout.nextFontSize(230, available, 12), 11.75);

  let size = 12;
  let steps = 0;
  while (size > layout.QUOTE_NAME_MIN_FONT) {
    const next = layout.nextFontSize(400, available, size);
    if (next === null) break;
    assert.equal(next, Math.round((size - 0.25) * 100) / 100);
    size = next;
    steps += 1;
  }
  assert.equal(size, layout.QUOTE_NAME_MIN_FONT, "the smallest size is 9 px");
  assert.equal(layout.nextFontSize(400, available, size), null, "the shrink stops at the minimum");
  assert.ok(steps >= 10, "the font steps down in 0.25 px increments");
});

test("the info block mirrors the table columns", () => {
  // Right column = description column (289); left column ends at the quantity column.
  assert.equal(layout.QUOTE_FIELDS_RIGHT_WIDTH, 289);
  assert.ok(Math.abs(layout.QUOTE_FIELDS_LEFT_WIDTH - 404) <= 1, "left column ≈403");
  assert.ok(Math.abs(layout.QUOTE_FIELDS_LABEL_WIDTH - 126) <= 1, "label pill ≈126");
  assert.ok(
    layout.QUOTE_FIELDS_RIGHT_WIDTH + layout.QUOTE_FIELDS_LEFT_WIDTH + layout.QUOTE_FIELDS_COLUMN_GAP ===
      layout.QUOTE_CONTENT_WIDTH,
    "the two field columns and their gap fill the content box",
  );
});

test("class 1 (mechanic + startup + rail): the totals stay on the rail sheet", () => {
  const pages = pagesFor(fullAuto());
  // mechanic, startup (two sheets), rail + cabin.
  assert.equal(pages.length, 4);
  assert.equal(pages[0].showFields, true, "page 1 carries the info block");
  assert.equal(pages.slice(1).every((page) => !page.showFields), true);

  const mechanic = pages[0];
  assert.equal(mechanic.chunks.length, 1);
  assert.equal(mechanic.chunks[0].rows.length, 11);
  assert.equal(mechanic.chunks[0].showSubtotal, true);
  assert.equal(mechanic.showTotals, false);
  assert.equal(mechanic.showLogo, true, "the mechanic subtotal ends above the bottom logo");

  const last = pages[pages.length - 1];
  assert.equal(last.showTotals, true, "pills and the grand total end the document");
  assert.equal(last.showLogo, true, "the totals sheet keeps the bottom logo and its fading rule, like every other sheet");
  assert.ok(last.logoScale < 1, "the logo shrinks so the totals stay above the fading rule");
  assert.equal(last.showSignature, false, "the totals leave no room for the signature line above the logo");
  assert.deepEqual(
    layout.getTotalPills(fullAuto()).map((item) => item.category),
    ["mechanic", "rail", "startup"],
  );

  // The cabin row has no subtotal and shares the rail sheet.
  const rail = last.chunks;
  assert.deepEqual(rail.map((chunk) => chunk.category), ["rail", "cabin"]);
  assert.equal(rail[0].showSubtotal, true);
  assert.equal(rail[1].showSubtotal, false);
  assertInsideSheets(pages);
});

test("class 1: the startup section fits two sheets, with its title and its logo", () => {
  const pages = pagesFor(fullAuto());
  const startup = startupPages(pages);
  assert.equal(startup.length, 2);
  assert.equal(startup.reduce((sum, page) => sum + startupRows(page), 0), 37);
  for (const page of startup) {
    assert.equal(page.chunks[0].showTitle, true, "title bar on both startup sheets");
    assert.equal(page.chunks[0].rowHeight, startup[0].chunks[0].rowHeight, "same row height on both sheets");
    assert.equal(page.chunks[0].rowGap, startup[0].chunks[0].rowGap, "same gap on both sheets");
  }
  assert.deepEqual(startup.map((page) => page.chunks[0].showSubtotal), [false, true]);
  assert.equal(startup[1].showLogo, true, "the startup subtotal sheet keeps the bottom logo");
  // Row numbering continues across the section and its sheets.
  assert.deepEqual(startup.map((page) => page.chunks[0].firstRowNumber), [12, 12 + startupRows(startup[0])]);
  assertInsideSheets(pages);
});

test("class 1: 40 startup rows compress, but never below the minimum", () => {
  const pages = pagesFor(fullSemi());
  const startup = startupPages(pages);
  assert.equal(startup.length, 2);
  assert.equal(startup.reduce((sum, page) => sum + startupRows(page), 0), 40);
  const { rowHeight, rowGap } = startup[0].chunks[0];
  assert.ok(rowHeight < layout.QUOTE_ROW_HEIGHT, "rows are compressed");
  assert.ok(rowHeight >= layout.QUOTE_ROW_MIN_HEIGHT, "row height never drops below 28 px");
  assert.ok(rowGap >= layout.QUOTE_ROW_MIN_GAP, "row gap never drops below 5 px");
  // Mechanic and rail keep the design metrics.
  assert.equal(pages[0].chunks[0].rowHeight, layout.QUOTE_ROW_HEIGHT);
  assert.equal(pages[3].chunks[0].rowHeight, layout.QUOTE_ROW_HEIGHT);
  assertInsideSheets(pages);
});

test("class 2: mechanic + startup keeps the totals and the logo on the last sheet", () => {
  const sections = [section("mechanic", "مکانیک", 11, 1), section("startup", "راه‌اندازی", 6, 12)];
  const pages = pagesFor(sections);
  assert.equal(pages.length, 2);
  const last = pages[1];
  assert.equal(last.showTotals, true);
  assert.equal(last.showSignature, true);
  assert.equal(last.showLogo, true, "this package keeps the bottom logo under the totals");
  assert.equal(last.logoScale, 1);
  assert.deepEqual(
    layout.getTotalPills(sections).map((item) => item.category),
    ["mechanic", "startup"],
  );
});

test("class 2: a full last sheet shrinks the bottom logo, never the rows", () => {
  // A 13-row startup section leaves little room under the totals.
  const pages = pagesFor([section("mechanic", "مکانیک", 1, 1), section("startup", "راه‌اندازی", 13, 2)]);
  const last = pages[pages.length - 1];
  assert.equal(last.showTotals, true);
  assert.equal(last.showLogo, true);
  assert.ok(last.logoScale < 1, "the logo scales down to give the totals room");
  assert.ok(last.logoScale >= layout.QUOTE_BOTTOM_LOGO_MIN_SCALE, "but never below half size");
});

test("class 2: 40 startup rows with totals still fit two sheets", () => {
  const pages = pagesFor([section("mechanic", "مکانیک", 11, 1), section("startup", "راه‌اندازی", 40, 12)]);
  assert.equal(pages.length, 3, "mechanic sheet + two startup sheets");
  const startup = startupPages(pages);
  assert.equal(startup.length, 2);
  assert.equal(startup[1].showTotals, true);
  assert.equal(startup[1].showLogo, true);
  assertInsideSheets(pages);
});

test("class 3: one section ends with its own subtotal and no pills", () => {
  const pages = pagesFor([section("rail", "ریل", 9, 1)]);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].showTotals, false);
  assert.equal(pages[0].showFields, true);
  assert.equal(pages[0].showLogo, true);
  assert.equal(pages[0].showSignature, false);
  assert.equal(pages[0].chunks[0].showSubtotal, true);

  const mechanic = pagesFor([section("mechanic", "مکانیک", 11, 1)]);
  assert.equal(mechanic.length, 1);
  assert.equal(mechanic[0].showTotals, false);
  assert.equal(mechanic[0].chunks[0].showSubtotal, true);
});

test("a 40-row single startup section fits two sheets without pills", () => {
  const pages = pagesFor([section("startup", "راه‌اندازی", 40, 1)]);
  assert.equal(pages.length, 2);
  assert.equal(pages.every((page) => page.showTotals === false), true);
  assert.equal(pages[0].showFields, true);
  assert.equal(pages[1].showFields, false);
  assert.equal(pages[1].chunks[0].showSubtotal, true);
  assertInsideSheets(pages);
});

test("startup never needs more than two sheets, up to 41 rows", () => {
  for (let count = 1; count <= 41; count += 1) {
    for (const sections of [
      [section("startup", "راه‌اندازی", count, 1)],
      [section("mechanic", "مکانیک", 11, 1), section("startup", "راه‌اندازی", count, 12)],
      [
        section("mechanic", "مکانیک", 11, 1),
        section("startup", "راه‌اندازی", count, 12),
        section("rail", "ریل", 9, 52 + count),
      ],
    ]) {
      const pages = pagesFor(sections);
      assert.ok(startupPages(pages).length <= 2, `${count} startup rows in ${sections.length} sections`);
      assertInsideSheets(pages);
    }
  }
});

test("an even longer startup section keeps the compression limits", () => {
  for (let count = 42; count <= 60; count += 1) {
    const pages = pagesFor([section("mechanic", "مکانیک", 11, 1), section("startup", "راه‌اندازی", count, 12)]);
    for (const page of startupPages(pages)) {
      assert.ok(page.chunks[0].rowHeight >= layout.QUOTE_ROW_MIN_HEIGHT, `${count} rows: row height`);
      assert.ok(page.chunks[0].rowGap >= layout.QUOTE_ROW_MIN_GAP, `${count} rows: row gap`);
    }
    assertInsideSheets(pages);
  }
});

test("a split section fills its sheets from the top instead of spreading rows", () => {
  const pages = pagesFor([section("startup", "راه‌اندازی", 24, 1)]);
  assert.equal(pages.length, 2);
  const [first, second] = pages.map(startupRows);
  assert.ok(first > second, `first sheet holds more rows (${first} vs ${second})`);
  assert.equal(first + second, 24);
});

test("a full sheet leaves no room for the bottom logo", () => {
  const pages = pagesFor([section("mechanic", "مکانیک", 18, 1)]);
  assert.equal(pages.length, 2);
  assert.equal(pages[0].chunks[0].rows.length, 15);
  assert.equal(pages[0].showLogo, false, "the page ends below the logo top");
  assert.equal(pages[1].chunks[0].showSubtotal, true);
  assert.equal(pages[1].showLogo, true);
});

test("an empty quote still yields one sheet with the info block", () => {
  const pages = pagesFor([]);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].showFields, true);
  assert.equal(pages[0].chunks.length, 0);
  assert.equal(pages[0].showTotals, false);
});

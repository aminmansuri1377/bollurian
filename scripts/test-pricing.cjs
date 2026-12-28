/* Source-based domain tests. Runs with the existing TypeScript dependency only. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "bollurian-pricing-"));
let assertions = 0;
function equal(actual, expected, label) { assert.deepEqual(actual, expected, label); assertions += 1; }
function near(actual, expected, label) { assert.ok(Math.abs(actual - expected) < 1e-8, label); assertions += 1; }
function throws(callback, label) { assert.throws(callback, label); assertions += 1; }
function readJSON(file) { return JSON.parse(fs.readFileSync(path.join(root, file), "utf8")); }
function load(name) { return require(path.join(temp, "lib/price-manager", `${name}.js`)); }

async function run() {
  fs.mkdirSync(path.join(temp, "lib/price-manager"), { recursive: true });
  fs.cpSync(path.join(root, "data"), path.join(temp, "data"), { recursive: true });
  for (const name of fs.readdirSync(path.join(root, "lib/price-manager"))) {
    if (!name.endsWith(".ts")) continue;
    const fileName = path.join(root, "lib/price-manager", name);
    const compiled = ts.transpileModule(fs.readFileSync(fileName, "utf8"), {
      fileName, reportDiagnostics: true,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    });
    equal(compiled.diagnostics.filter((d) => d.category === ts.DiagnosticCategory.Error).length, 0, `${name}: syntax`);
    fs.writeFileSync(path.join(temp, "lib/price-manager", name.replace(/\.ts$/, ".js")), compiled.outputText);
  }

  const { INITIAL_SETTINGS, PACKAGE_OPTIONS, GEARBOX_PACKAGE_OPTIONS, GEARBOX_STOPS, GEARLESS_PACKAGE_OPTIONS, SUPPORTED_STOPS, WORKBOOK_STOPS, DEMO_BASE_PRICE, GROUP_ORDER } = load("constants");
  const { GEARLESS_CAPACITIES, getGearlessPackages, getGearlessPackageOptions, correctGearlessPackage, getGearlessRailDefault, switchMotor, changeCapacity, changeStops, rulesCapacity } = load("gearless-rules");
  const { PRODUCTS: products } = load("catalog");
  const { calculateRow, calculateLineTotal, groupRowsByCategory, buildQuote, buildWorkbookComparison, selectProducts } = load("calculations");
  const { isBrandSelectable, resolveBrand, getPriceKey, SINGLE_BRAND_PRODUCT_IDS } = load("brand-rules");
  const { getPackageProductIds } = load("package-rules");
  const { RAIL_TYPES, DEFAULT_RAIL_SELECTION, normalizeRailSelection, selectRailType, getRailChoices, shouldMergeRailBolts, getRailProductIds, getRailFamily } = load("rail-rules");
  const { getQuantityOverrideKey, resolveWorkbookQuantity } = load("quantity-rules");
  const { getMasterPrice, comparePrices } = load("master-price");
  const { parseSettings, updateNumericSetting, createDemoSettings, resetSessionSettings } = load("settings");
  const { parseNumericInput } = load("format");
  const persistence = load("persistence");
  const workbook = readJSON("tests/fixtures/workbook-reference.json");
  /** Client request: the printed unit of these rows, where it differs from the workbook's own unit. */
  const UNIT_OVERRIDES = { M011: "کیلو", R004: "عدد", R009: "متر", R010: "متر", R017: "عدد", R028: "عدد", R034: "عدد", R036: "عدد", R008: "عدد", R011: "عدد", R013: "عدد", R020: "عدد", R031: "عدد" };
  const invoices = readJSON("data/reference/invoices.json").invoices;
  const stopInvoices = readJSON("data/reference/stop-invoices.json").invoices;
  const membership = readJSON("data/reference/package-membership.json");
  const byId = new Map(products.map((p) => [p.id, p]));
  const sourceById = new Map(workbook.records.map((p) => [p.id, p]));

  // 1. All workbook formulas and all invoice rows are retained as auditable evidence.
  equal(workbook.formulas.length, 248, "248 original formulas, including array formulas");
  equal(workbook.records.length, 49, "48 products plus the R038 placeholder");
  equal(workbook.stopHeaders, ["6 \u062a\u0648\u0642\u0641", "7 \u062a\u0648\u0642\u0641", "8 \u062a\u0648\u0642\u0641"], "The MATCH source headers are text");
  equal(workbook.stopHeaders.includes(workbook.selectedStop), false, "Documented source MATCH mismatch");
  equal(invoices.length, 8, "All eight PDFs reviewed");
  equal(invoices.reduce((sum, invoice) => sum + invoice.rows.length, 0), 364, "All 364 printed invoice rows mapped");
  equal(invoices.find((i) => i.invoiceNumber === "17784").rows.length, 58, "Newest automatic list: 58 rows incl. all-steel cabin");
  equal(invoices.find((i) => i.invoiceNumber === "19381").rows.length, 60, "Newest semi-automatic list: 60 rows");
  equal(SUPPORTED_STOPS, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12], "3 to 12 stops: every stop count has the client's printed invoices");
  equal(WORKBOOK_STOPS, [6, 7, 8], "Excel has exactly three stop columns (kept as evidence)");
  equal(stopInvoices.map((i) => `${i.stops}/${i.family}`), ["3/auto", "3/semi", "4/auto", "4/semi", "6/auto", "6/semi", "7/auto", "7/semi", "8/auto", "8/semi", "9/auto", "9/semi", "10/auto", "10/semi", "11/auto", "12/auto"], "16 new invoices: 3 to 12 stops (11 and 12 automatic only)");
  equal(INITIAL_SETTINGS.stops, 5, "Default is the fully specified 5-stop list");
  equal(products.length, 92, "91 products plus placeholder");
  equal(new Set(products.map((p) => p.id)).size, products.length, "No duplicate catalog IDs");
  const railDemoPrice = { T5: 1000, T9: 2000, "T16.T89": 3000, "T16.T90": 4000 };
  for (const product of products) equal(product.price, product.rail ? railDemoPrice[product.rail.type] : DEMO_BASE_PRICE, `${product.id}: demo base price (rail parts: one distinct price per type)`);

  // Literal source-cell comparisons: no linear extrapolation or five-stop substitution.
  // Client request: the printed unit of a few rows was changed, so those units are no longer
  // the workbook's. The workbook unit stays in the fixture as evidence; the catalog holds the new one.
  for (const record of workbook.records) {
    const product = byId.get(record.id);
    const expectedUnit = UNIT_OVERRIDES[record.id] ?? record.unit;
    equal(product.unit, expectedUnit, `${record.id}: unit (workbook unit unless the client changed it)`);
    equal(product.workbookRow, record.masterRow, `${record.id}: row provenance`);
    for (const stops of WORKBOOK_STOPS) {
      const row = calculateRow(product, { ...INITIAL_SETTINGS, stops }, resolveWorkbookQuantity(product, stops));
      const expected = record.quantities[String(stops)];
      equal(row.quantity, expected, `${record.id}/${stops}: exact lookup`);
      equal(row.total, expected === null ? null : expected * 1000, `${record.id}/${stops}: E * G`);
    }
  }

  // Explicit independent golden sums from the supplied rows, not cached zero sums.
  const demoTotals = { 6: [208000, 198000, 406000], 7: [226000, 225000, 451000], 8: [244000, 258000, 502000] };
  const originalTotals = { 6: [55884000, 155721000, 211605000], 7: [58638000, 161471000, 220109000], 8: [61392000, 168941000, 230333000] };
  const sourcePrices = Object.fromEntries(workbook.records.filter((p) => p.currentPrice !== null).map((p) => [p.id, p.currentPrice]));
  for (const stops of WORKBOOK_STOPS) {
    const demo = buildWorkbookComparison(products, { ...INITIAL_SETTINGS, stops });
    equal([demo.subtotals.mechanic, demo.subtotals.startup, demo.total], demoTotals[stops], `Workbook demo SUMIF/SUM ${stops}`);
    const original = buildWorkbookComparison(products, { ...INITIAL_SETTINGS, stops, prices: sourcePrices });
    equal([original.subtotals.mechanic, original.subtotals.startup, original.total], originalTotals[stops], `Original-price SUMIF/SUM ${stops}`);
  }

  // 2. Package membership: the newest client lists (17784 / 19381) fix the row set; the startup group
  //    follows the client's newer row order, while rail and cabin keep the invoice order.
  const retired = new Set(membership.retired);
  /** Client order of the startup group; the semi-only rows are not in the list and stay last. */
  const CLIENT_STARTUP_ORDER = [
    "P-MOTOR-6.1", "P-MOTOR-7.3", "P-CONTROL-7.5", "P-CONTROL-11", "P-LANDING-DOOR", "R020",
    "R029", "R002", "R016", "R017", "R003", "R037", "R036", "R034", "P-EARTH-WIRE", "R031",
    "R030", "R009", "R010", "R011", "R023", "R022", "R025", "R035", "R001", "R032",
    "R015", "R019", "R006", "R024", "R005", "R004", "R012", "R013", "R008", "R028",
    "R007", "P-STARTUP-BOLT10", "P-STARTUP-BOLT8",
    "P-SEMI-DICTATOR", "P-SEMI-LOCK", "P-SEMI-SPRING",
  ];
  const CLIENT_STARTUP_RANK = new Map(CLIENT_STARTUP_ORDER.map((id, index) => [id, index]));
  const MECHANIC_ROWS = membership.mechanic.length;
  const reviseOrder = (ids) => {
    const rest = ids.filter((id) => !CLIENT_STARTUP_RANK.has(id));
    const startup = ids
      .filter((id) => CLIENT_STARTUP_RANK.has(id))
      .sort((a, b) => CLIENT_STARTUP_RANK.get(a) - CLIENT_STARTUP_RANK.get(b));
    return [...rest.slice(0, MECHANIC_ROWS), ...startup, ...rest.slice(MECHANIC_ROWS)];
  };
  // Older invoices are evidence of the family sets only: P-SEMI-CAM is retired, and the client wants the all-steel cabin last in EVERY package.
  // The all-steel cabin closes only the four packages that contain the startup list (client message 1405/08/12).
  const CABIN_PACKS = new Set(["mech-auto", "mech-semi", "full-auto", "full-semi"]);
  const config = (capacity = "4-6", stops = 5, railTypes = DEFAULT_RAIL_SELECTION) => ({ capacity, stops, railTypes });
  const adapt = (ids, capacity = "4-6", packageId = "full-auto") => [...ids.filter((id) => !retired.has(id) && (CABIN_PACKS.has(packageId) || !membership.closing.includes(id))).map((id) => (capacity === "8" ? membership.capacity8Substitutions[id] ?? id : id)), ...(CABIN_PACKS.has(packageId) ? membership.closing.filter((id) => !ids.includes(id)) : [])];
  for (const invoice of invoices) {
    const capacity = invoice.capacity || "4-6";
    const expected = adapt(invoice.rows.map((row) => row.productId), capacity, invoice.packageId).sort();
    equal(getPackageProductIds(invoice.packageId, config(capacity)).sort(), expected, `Invoice ${invoice.invoiceNumber}: family membership`);
    for (const row of invoice.rows) equal(byId.has(row.productId) || retired.has(row.productId), true, `Invoice ${invoice.invoiceNumber}/${row.row}: mapped product exists`);
  }
  for (const number of ["17784", "19381"]) {
    const invoice = invoices.find((i) => i.invoiceNumber === number);
    for (const row of invoice.rows) {
      if (isBrandSelectable(byId.get(row.productId))) continue; // brand-dependent names (base name + chosen brand)
      equal(byId.get(row.productId).name, row.printedName, `Invoice ${number}/${row.row}: catalog name is the printed name`);
    }
    equal(getPackageProductIds(invoice.packageId, config()), adapt(reviseOrder(invoice.rows.map((r) => r.productId)), "4-6", invoice.packageId), `Invoice ${number}: exact row order`);
  }
  for (const id of retired) equal(byId.has(id), false, `${id}: retired product is not in the catalog`);
  const fullAuto = invoices.find((i) => i.invoiceNumber === "17784");
  equal(getPackageProductIds("rail", config()), fullAuto.rows.slice(48, -1).map((r) => r.productId), "Rail-only is the rail block of the full-auto list (no cabin)");
  const semiIds = getPackageProductIds("semi", config());
  // Client startup order: motor, controller, doors, travelling cable, overload, then the rest of the list.
  equal(semiIds.indexOf("P-LANDING-DOOR") < semiIds.indexOf("P-SEMI-DICTATOR"), true, "Semi: the client startup rows come before the semi-only dictator");
  equal(semiIds.slice(0, 9), ["P-MOTOR-6.1", "P-CONTROL-7.5", "P-LANDING-DOOR", "R020", "R029", "R002", "R016", "R017", "R003"], "Semi: client startup order");
  equal(getPackageProductIds("auto", config()).slice(0, 9), ["P-MOTOR-6.1", "P-CONTROL-7.5", "P-LANDING-DOOR", "R020", "R029", "R002", "R016", "R017", "R003"], "Automatic: same client startup order");
  equal(semiIds.slice(-3), ["P-SEMI-DICTATOR", "P-SEMI-LOCK", "P-SEMI-SPRING"], "Semi-only rows stay after the client list");
  equal(semiIds.includes("P-SEMI-CAM"), false, "No mechanical cam in the newest semi list");
  // Printed quantity of every standard row ("slot") of the 14 client lists: 5 stops (17784 / 19381) and the 14 new invoices.
  const slotName = (productId) => {
    const part = /^P-(RAIL|BRACKET|CLIP)-T(5|9)$/.exec(productId);
    if (part) return `RAIL:T${part[2]}:${{ RAIL: "rail", BRACKET: "bracket", CLIP: "clip" }[part[1]]}`;
    if (productId.startsWith("P-MOTOR")) return "MOTOR";
    if (productId.startsWith("P-CONTROL")) return "CONTROL";
    return productId === "P-STEEL-CABIN" ? "CABIN" : productId;
  };
  const printedSlots = (stops, family) => stops === 5
    ? Object.fromEntries(invoices.find((i) => i.invoiceNumber === (family === "semi" ? "19381" : "17784")).rows.map((r) => [slotName(r.productId), r.printedQuantity]))
    : Object.fromEntries(stopInvoices.find((i) => i.stops === stops && i.family === family).rows.map((r) => [r.slot, r.printedQuantity]));
  const standardRow = Object.fromEntries(Object.entries(membership.stopVariants).flatMap(([row, variants]) => variants.map((id) => [id, row])));
  // Client rules by capacity (1405/08/12): rope 10 is 4 x (8 persons: 5 x) the number in its description; fixed counts for three mechanic rows.
  const ROPE_LENGTH = { 3: 14, 4: 18, 5: 21, 6: 24, 7: 28, 8: 32, 9: 35, 10: 40, 11: 43, 12: 47 };
  const CAPACITY_COUNTS = { "4-6": { M009: 8, M006: 24, M011: 780 }, "8": { M009: 10, M006: 32, M011: 1000, "P-PULLEY-40X5": 1 } };
  /** Independent expectation of one quantity: printed list + client rules. */
  const expectedQuantity = (stops, family, capacity, product) => {
    const printed = printedSlots(stops, family);
    if (product.rail) return printed[`RAIL:${getRailFamily(product.rail.type) === "T16" ? "T9" : product.rail.type}:${product.rail.kind}`];
    if (product.id === "M001") return (capacity === "8" ? 5 : 4) * ROPE_LENGTH[stops];
    const fixed = CAPACITY_COUNTS[capacity][product.id];
    if (fixed !== undefined) return fixed;
    const slot = slotName(standardRow[product.id] ?? product.id);
    return ["CABIN", "MOTOR", "CONTROL"].includes(slot) ? 1 : printed[slot];
  };
  const constantOne = new Set(["P-STEEL-CABIN", "P-MOTOR-6.1", "P-MOTOR-7.3", "P-CONTROL-7.5", "P-CONTROL-11", "P-EARTH-WIRE", "P-PULLEY-40X5"]);
  const counts = { rail: 9, mechanic: 11, auto: 37, semi: 40, "mech-auto": 49, "mech-semi": 52, "full-auto": 58, "full-semi": 61 };
  const motorBrands = ["\u0628\u0647\u0631\u0627\u0646", "\u0627\u0644\u06a9\u0648", "ABB"];
  const controlBrands = ["\u062f\u0627\u062a\u06cc\u0633", "\u067e\u0627\u06cc\u0627", "\u0622\u0631\u06cc\u0627\u0646"];
  let combinations = 0;
  for (const { value: pack } of GEARBOX_PACKAGE_OPTIONS) for (const stops of GEARBOX_STOPS) for (const capacity of ["4-6", "8"]) for (const motor of ["gearbox", "gearless"]) {
    combinations += 1;
    const family = pack.includes("semi") ? "semi" : "auto";
    const settings = { ...INITIAL_SETTINGS, pack, stops, capacity, motor };
    const quote = buildQuote(products, settings);
    // Rows the printed list of this stop count does not contain (for example screws-and-plugs in 6-stop list 15587) are not part of the package.
    const printed = printedSlots(stops, family);
    const absent = getPackageProductIds(pack, config(capacity, 5)).filter((id) => !/^P-(RAIL|BRACKET|CLIP)-/.test(id) && id !== "P-STEEL-CABIN" && printed[slotName(standardRow[id] ?? id)] === undefined && !(id in CAPACITY_COUNTS[capacity]) && id !== "M001" && !/^P-(MOTOR|CONTROL)/.test(id) && id !== "P-PULLEY-40X5");
    equal(quote.rows.length, counts[pack] - absent.length, `${pack}/${stops}: exact row count`);
    equal(new Set(quote.rows.map((r) => r.product.id)).size, quote.rows.length, `${pack}/${stops}: no duplicate invoice row`);
    equal(quote.incompleteRows.length, 0, `${pack}/${stops}: nothing blank at any stop count`);
    if (CABIN_PACKS.has(pack)) {
      equal(quote.rows.at(-1).product.id, "P-STEEL-CABIN", `${pack}: all-steel cabin is the last row`);
      equal(quote.rows.at(-1).quantity, 1, `${pack}: one all-steel cabin`);
    } else equal(quote.rows.some((r) => r.product.id === "P-STEEL-CABIN"), false, `${pack}: no all-steel cabin in this package`);
    const motors = quote.rows.filter((r) => r.product.id.startsWith("P-MOTOR-"));
    equal(motors.length, ["rail", "mechanic"].includes(pack) ? 0 : 1, `${pack}: motor only belongs to startup`);
    if (motors.length) {
      equal(motors[0].product.powerKw, capacity === "8" ? 7.3 : 6.1, "Client motor power rule: 6.1 kW for 4-6 persons, 7.3 kW for 8");
      equal(motors[0].product.brands, motorBrands, "Motor brands: Behran, Elco, ABB");
      const control = quote.rows.find((r) => r.product.id.startsWith("P-CONTROL"));
      equal(control.product.powerKw, capacity === "8" ? 11 : 7.5, "Client controller rule: 7.5 kW for 4-6 persons, 11 kW for 8");
      equal(control.product.brands, controlBrands, "Controller brands: Datis, Paya, Aryan");
    }
    let expectedTotal = 0;
    for (const row of quote.rows) {
      const expected = expectedQuantity(stops, family, capacity, row.product);
      equal(expected !== undefined, true, `${pack}/${stops}/${row.product.id}: the printed list contains this row`);
      equal(row.quantity, expected, `${pack}/${stops}/${capacity}/${row.product.id}: quantity`);
      equal(row.quantitySource, "invoice", `${pack}/${stops}/${row.product.id}: quantities come from the printed invoices`);
      expectedTotal += expected * row.unitPrice;
    }
    equal(quote.total, expectedTotal, "Package total sums every selected line");
    equal(Object.values(quote.subtotals).reduce((a, b) => a + b, 0), quote.total, "Category totals reconcile");
    for (const id of membership.workbookOnly) equal(quote.rows.some((r) => r.product.id === id), false, "Workbook-only items are not silently assigned to a PDF package");
  }
  equal(combinations, 256, "8 packages x 8 stops (3-10) x 2 capacities x 2 drive types");
  for (const id of ["P-CABIN-DOOR", "P-DOOR-MOTOR", "P-RAIL-FASTEN"]) equal(byId.has(id), false, "Remove duplicate/invented legacy rows");
  // Client (1405/08/19): both families use the SAME two brand-selectable door rows (cabin door, then landing door),
  // then the motor and the controller. Requested layout: this block comes BEFORE the startup rows.
  for (const stops of GEARBOX_STOPS) for (const pack of ["auto", "semi", "mech-auto", "mech-semi", "full-auto", "full-semi"]) {
    const ids = selectProducts(products, { ...INITIAL_SETTINGS, pack, stops }).map((p) => p.id);
    const door = ids.indexOf("R020");
    // The block sits after the mechanic rows when the package has them, before the startup rows.
    const mechanic = ids.indexOf("M001") === 0 ? membership.mechanic.length : 0;
    equal(ids.slice(mechanic, mechanic + 4), ["P-MOTOR-6.1", "P-CONTROL-7.5", "P-LANDING-DOOR", "R020"], `${pack}/${stops}: motor, controller, landing door and cabin door after the mechanic rows`);
    equal(ids.indexOf("R029") > door, true, `${pack}/${stops}: the startup rows follow the door/motor block`);
  }
  for (const id of ["R020", "P-LANDING-DOOR"]) equal([isBrandSelectable(byId.get(id)), resolveBrand(byId.get(id), undefined)], [true, "روانکار فول"], `${id}: door brand can be chosen, first brand is the default`);
  for (const id of ["P-SEMI-DOOR", "P-SEMI-CABIN-DOOR"]) equal(byId.has(id), false, `${id}: replaced by the shared door rows`);

  // Price groups: mechanic, startup, rail, cabin appear in that order, each group contiguous, each with its own subtotal.
  equal(GROUP_ORDER, ["mechanic", "startup", "rail", "cabin"], "Four price groups");
  equal([...new Set(products.map((p) => p.group))].sort(), [...GROUP_ORDER].sort(), "Catalog uses only the four groups");
  const expectedGroups = { rail: ["rail"], mechanic: ["mechanic"], auto: ["startup"], semi: ["startup"], "mech-auto": ["mechanic", "startup", "cabin"], "mech-semi": ["mechanic", "startup", "cabin"], "full-auto": ["mechanic", "startup", "rail", "cabin"], "full-semi": ["mechanic", "startup", "rail", "cabin"] };
  for (const stops of GEARBOX_STOPS) for (const capacity of ["4-6", "8"]) for (const [pack, groups] of Object.entries(expectedGroups)) {
    const quote = buildQuote(products, { ...INITIAL_SETTINGS, pack, stops, capacity });
    const sections = groupRowsByCategory(quote.rows);
    equal(sections.map((s) => s.category), groups, `${pack}/${stops}/${capacity}: groups in order`);
    equal(sections.flatMap((s) => s.rows.map((r) => r.product.id)), quote.rows.map((r) => r.product.id), `${pack}/${stops}/${capacity}: grouping keeps the row order (groups are contiguous)`);
    equal(sections.map((s) => s.firstRowNumber), sections.map((_, i) => 1 + sections.slice(0, i).reduce((n, s) => n + s.rows.length, 0)), `${pack}/${stops}/${capacity}: numbering continues across groups`);
    equal(sections.map((s) => s.subtotal), sections.map((s) => quote.subtotals[s.category]), `${pack}/${stops}/${capacity}: group subtotal equals the category total`);
    equal(sections.reduce((sum, s) => sum + s.subtotal, 0), quote.total, `${pack}/${stops}/${capacity}: group subtotals add up to the grand total`);
  }
  equal(groupRowsByCategory(buildQuote(products, { ...INITIAL_SETTINGS, pack: "full-auto" }).rows).map((s) => s.hasSubtotal), [true, true, true, false], "Only the single-row cabin group has no subtotal");
  const cabinOnly = groupRowsByCategory(buildQuote(products, { ...INITIAL_SETTINGS, pack: "full-auto", excluded: ["P-STEEL-CABIN"] }).enabledRows);
  equal(cabinOnly.map((s) => s.category), ["mechanic", "startup", "rail"], "A group whose rows are all excluded disappears from the PDF");

  // 3. Readable numeric rules, not formatting-driven rounding.
  equal(calculateLineTotal(3, 0.333), 0.9990000000000001, "No Math.round absent from Excel");
  equal(calculateLineTotal(0, 1000), 0, "Zero quantity is not missing");
  equal(calculateLineTotal(96, 0), 0, "Zero price is not missing");
  equal(calculateLineTotal(null, 1000), null, "Blank quantity propagates");
  equal(calculateLineTotal(1, null), null, "Blank price propagates");
  equal(calculateLineTotal(-1, 1000), null, "Reject negative quantity");
  equal(calculateLineTotal(Infinity, 1000), null, "Reject infinity");
  equal(comparePrices(null, 1000).ratio, null, "Blank current price");
  equal(comparePrices(1000, null).status, "\u0628\u062f\u0648\u0646 \u0645\u0642\u0627\u06cc\u0633\u0647", "Excel no-comparison state");
  near(comparePrices(1200, 1000).ratio, 0.2, "Excel percent increase");
  near(comparePrices(800, 1000).ratio, -0.2, "Excel percent decrease");
  equal(comparePrices(1000, 1000).status, "\u0628\u062f\u0648\u0646 \u062a\u063a\u06cc\u06cc\u0631", "Excel unchanged state");
  equal(comparePrices(1, 0).ratio, null, "Zero previous price has no percentage");
  equal(comparePrices(0, 1000).ratio, -1, "Zero current price still compares");

  // 4. Overrides are scoped and legacy data is retained, not reset on application load.
  const product = byId.get("M001");
  let manual = updateNumericSetting({ ...INITIAL_SETTINGS, stops: 6 }, "quantities", "M001", 3);
  equal(calculateRow(product, manual).quantity, 3, "Manual count");
  equal(calculateRow(product, { ...manual, stops: 7 }).quantity, 112, "No leak into another stop");
  equal(calculateRow(product, { ...manual, capacity: "8" }).quantity, 120, "No leak into another capacity (8 persons: 5 x 24)");
  equal(calculateRow(product, { ...manual, pack: "mechanic" }).quantity, 96, "No leak into another package");
  equal(calculateRow(product, { ...manual, motor: "gearless" }).quantity, 96, "No leak into another drive type");
  equal(calculateRow(product, updateNumericSetting(manual, "quantities", "M001", null)).quantity, 96, "Clear override restores the printed quantity");
  equal(calculateRow(product, updateNumericSetting(manual, "quantities", "M001", 0)).total, 0, "Manual zero");
  equal(calculateRow(product, { ...manual, excluded: ["M001"] }).total, null, "Excluded line not charged");
  for (const stops of [1, 2, 13, 14]) equal(calculateRow(product, { ...INITIAL_SETTINGS, stops }).quantity, null, "Never extrapolate unsupported stops");
  equal([11, 12].map((stops) => calculateRow(product, { ...INITIAL_SETTINGS, stops }).quantity), [172, 188], "11 and 12 stops read their own printed lists (4 x 43, 4 x 47)");
  const legacy = { pack: "mechanic", stops: 7, capacity: "4-6", motor: "gearbox", prices: { M001: 5555 }, quantities: { M001: 23 }, rate: 0 };
  const migrated = parseSettings(legacy);
  equal(migrated.prices.M001, 5555, "Preserve customized master prices");
  equal(Object.keys(migrated.quantities).length, 0, "Old hand-typed counts are dropped: counts are read-only now");
  equal(calculateRow(product, migrated).quantity, 112, "Quantity comes from the printed 7-stop list (4 x 28), not a hidden number");
  equal(parseSettings(migrated), migrated, "Idempotent schema migration");
  const five = parseSettings({ ...legacy, stops: 5 });
  equal(five.stops, 5, "5 stops are supported");
  equal(calculateRow(product, five).quantity, 84, "5 stops read the printed invoice quantity, never a stored number");
  throws(() => parseSettings({ pack: "bad" }), "Invalid package rejected");
  equal(parseSettings({ ...legacy, prices: { M001: -5, M002: Infinity } }).prices, {}, "Invalid saved prices rejected");
  const reset = createDemoSettings({ ...migrated, previousPrices: { M001: 4000 }, excluded: ["M001"], customer: "x", customerPhone: "09120000000" });
  equal(getMasterPrice(product, reset), 1000, "Explicit demo reset");
  equal(reset.quantities, {}, "Reset manual counts, not source counts");
  equal(reset.previousPrices, {}, "Reset previous price comparison");
  equal([reset.customer, reset.customerPhone], ["x", "09120000000"], "Demo reset keeps the customer name and phone");
  equal(migrated.prices.M001, 5555, "No mutation of backed-up object");
  const session = resetSessionSettings({
    ...migrated, pack: "full-semi", motor: "gearless", capacity: "8", stops: 9,
    customer: "نام", customerPhone: "09120000000", quoteNumber: "Q-12",
    brands: { "P-MOTOR-6.1": motorBrands[0] }, railTypes: ["T9", "T16"],
    previousPrices: { M001: 4000 }, excluded: ["M001"], quantities: { M001: 7 },
  });
  equal([session.customer, session.customerPhone, session.quoteNumber], ["", "", ""], "Session reset clears the customer block");
  equal([session.pack, session.motor, session.capacity, session.stops], [INITIAL_SETTINGS.pack, INITIAL_SETTINGS.motor, INITIAL_SETTINGS.capacity, INITIAL_SETTINGS.stops], "Session reset restores the four elevator filters");
  equal(session.brands, {}, "Session reset clears the brand choices");
  equal([session.prices, session.previousPrices, session.excluded, session.railTypes], [migrated.prices, { M001: 4000 }, ["M001"], ["T9", "T16"]], "Session reset keeps stored prices, exclusions and rail types");

  for (const power of [6.1, 7.3]) motorBrands.forEach((brand, index) => {
    const motor = byId.get(`P-MOTOR-${power}`);
    const selected = calculateRow(motor, { ...INITIAL_SETTINGS, brands: { [motor.id]: brand } });
    equal([selected.brand, selected.unitPrice], [brand, 1000 * (index + 1)], "Each motor brand has its own price");
  });

  const quote = buildQuote(products, { ...INITIAL_SETTINGS, pack: "mechanic", stops: 6 });
  equal(quote.total, 976000, "Mechanic package at 6 stops: 976 units at the demo price, no cabin");
  equal(quote.subtotals.cabin, 0, "The mechanic package has no all-steel cabin");
  equal(parseNumericInput("\u06f1\u06f2\u06f3\u066c\u06f4\u06f5\u06f6\u066b\u06f5"), 123456.5, "Persian numeric input");
  equal(parseNumericInput("\u0661\u0662\u0663"), 123, "Arabic numeric input");
  equal(parseNumericInput(""), null, "Empty number");

  // 4b. Brands: single-model products can never be switched; multi-brand products price per brand.
  const singleModel = ["M010", "M006", "M005", "M004", "M003", "M011", "R032", "R011", "R009", "R010", "R001", "R028", "R034", "R013", "R019", "R008", "R006", "R035",
    "R007", "P-STARTUP-BOLT10", "P-STARTUP-BOLT8", "P-RAIL-BOLT12", "P-RAIL-BOLT10", "P-RAIL-BOLT8", "P-SEMI-SPRING",
    "P-BRACKET-T5", "P-BRACKET-T9", "P-CLIP-T5", "P-CLIP-T9", "P-STEEL-CABIN"];
  for (const id of singleModel) {
    equal(byId.has(id), true, `${id}: single-model product exists`);
    equal(SINGLE_BRAND_PRODUCT_IDS.has(id), true, `${id}: on the client's single-model list`);
    equal(isBrandSelectable(byId.get(id)), false, `${id}: brand cannot be chosen`);
    equal(isBrandSelectable({ ...byId.get(id), brands: ["A", "B"] }), false, `${id}: still locked even if brands were added later`);
    equal(resolveBrand({ ...byId.get(id), brands: ["A", "B"] }, "B"), "A", `${id}: a saved brand is ignored`);
  }
  for (const [id, brandList] of [["P-MOTOR-6.1", motorBrands], ["P-MOTOR-7.3", motorBrands], ["P-CONTROL-7.5", controlBrands], ["P-CONTROL-11", controlBrands]]) {
    const item = byId.get(id);
    equal(isBrandSelectable(item), true, `${id}: has a brand menu`);
    equal(item.brands, brandList, `${id}: brand list`);
    const prices = Object.fromEntries(brandList.map((brand, index) => [getPriceKey(item, brand), 5000 + index]));
    brandList.forEach((brand, index) => {
      const row = calculateRow(item, { ...INITIAL_SETTINGS, prices, brands: { [item.id]: brand } });
      equal([row.brand, row.unitPrice], [brand, 5000 + index], "Changing the brand changes the price to that brand's master price");
    });
    equal(calculateRow(item, { ...INITIAL_SETTINGS, prices: { [getPriceKey(item, brandList[2])]: 9000 }, brands: { [item.id]: brandList[1] } }).unitPrice, 2000, "A brand without a custom price keeps ITS OWN catalog price");
    equal(calculateRow(item, { ...INITIAL_SETTINGS, prices: { [item.id]: 7777 }, brands: { [item.id]: brandList[2] } }).unitPrice, 7777, "Legacy per-product price remains the fallback");
    // Data-level guarantee: every brand has its own, different catalog price.
    equal(brandList.every((brand) => typeof item.brandPrices[brand] === "number" && item.brandPrices[brand] > 0), true, `${id}: every brand has a price in the data`);
    equal(new Set(Object.values(item.brandPrices)).size, brandList.length, `${id}: brand prices are all different`);
    equal(Object.keys(item.brandPrices), brandList, `${id}: no price without a brand`);
  }
  for (const p of products) if (p.brands.length > 1 && !SINGLE_BRAND_PRODUCT_IDS.has(p.id)) equal(new Set(Object.values(p.brandPrices)).size, p.brands.length, `${p.id}: every multi-brand product has distinct brand prices`);
  // Client brand lists (1405/08/18): product name -> brands; the first brand is the default.
  const CLIENT_BRANDS = {
    M001: ["گوستاولف نواردار", "کنف آلمان"], M002: ["سفید", "خودرنگ"], M008: ["پرهام", "بهران", "پارس آسا"], "P-PULLEY-40X5": ["پرهام", "بهران", "پارس آسا"],
    M009: ["آسان شایان", "پرشیا", "آسا"], M007: ["آسان شایان یک متر", "آرمیتاژ"], R029: ["آسیا پلاس سیم بکسل دار", "تمام مس فوجی تک", "هدسان"],
    "P-EARTH-WIRE": ["هادی نور", "استاندارد", "خراسان"], R031: ["ایمان", "2رشته"], R030: ["معمولی", "تمام مس"], R002: ["زیرکابینی توربوسل", "مگنتی تکسل"],
    R016: ["پیشرو پلاستیکی با آهنربا", "فلزی راینو"], R017: ["شهاب", "یاشار"], R003: ["آلسن 1500", "ایستا 1500"], R025: ["معمولی", "اعلا"],
    R023: ["G07 مدیا نور آبی", "آذرتابش پلکسی نقره‌ای نور آبی"], R005: ["یاشار", "فلزی"], R004: ["20 سانت", "30 سانت"], R015: ["یاشار", "راینو"], R024: ["18 وات LED", "راینو"],
    "P-LANDING-DOOR": ["روانکار فول", "حریری", "یاران"], R020: ["روانکار فول", "حریری", "یاران"],
  };
  for (const [id, list] of Object.entries(CLIENT_BRANDS)) {
    const item = byId.get(id);
    equal([item.brands, isBrandSelectable(item), resolveBrand(item, undefined)], [list, true, list[0]], `${id}: client brand list, first brand is the default`);
    equal(list.map((brand) => item.brandPrices[brand]), list.map((_, index) => 1000 * (index + 1)), `${id}: every brand has its own price`);
  }
  const cabinButtons = products.filter((p) => p.id === "R022" || p.id.startsWith("P-CAB-BTN-"));
  equal(cabinButtons.length, 10, "Cabin button exists for 3 to 12 stops");
  for (const item of cabinButtons) equal([item.name, item.brands.length, isBrandSelectable(item), item.brands[0].startsWith("مدیا")], ["شستی کابین", 2, true, true], `${item.id}: cabin button brands, Media first`);
  const twoBrand = { ...byId.get("M001"), brands: ["A", "B"] };
  const brandPrices = { "M001::A": 4000, "M001::B": 5000 };
  equal(calculateRow(twoBrand, { ...INITIAL_SETTINGS, stops: 6, prices: brandPrices, brands: { M001: "B" } }).total, 96 * 5000, "Quantity x price of the chosen brand");
  equal(calculateRow(twoBrand, { ...INITIAL_SETTINGS, stops: 6, prices: brandPrices }).total, 96 * 4000, "First brand is the default");
  equal(calculateRow(byId.get("M003"), { ...INITIAL_SETTINGS, prices: { "M003::\u0627\u0644\u0645\u067e\u06cc\u06a9": 1 } }).unitPrice, 1000, "Single-model products ignore brand price keys");
  equal(products.filter((p) => p.source !== "excel" && Object.keys(p.quantities).length).map((p) => p.id).sort(), [...constantOne].sort(), "Only one-per-elevator items keep a catalog quantity next to the printed lists");
  const steel = byId.get("P-STEEL-CABIN");
  for (const stops of SUPPORTED_STOPS) {
    const row = calculateRow(steel, { ...INITIAL_SETTINGS, stops });
    equal([row.quantity, row.total], [1, 1000], `Steel cabin ${stops}`);
    equal(row.quantitySource, "invoice", "Steel cabin source");
    equal(row.quantityReference.includes("\u062a\u0639\u062f\u0627\u062f_\u062a\u0648\u0642\u0641"), false, "Steel cabin never claims a worksheet cell");
  }
  equal(INITIAL_SETTINGS.customerPhone, "", "Customer phone defaults to empty");
  equal(parseSettings({ ...legacy, customerPhone: "09121234567", rate: 30 }).customerPhone, "09121234567", "Customer phone is stored");
  equal("rate" in parseSettings({ ...legacy, rate: 30 }), false, "The removed percentage adjustment is ignored in old saved data");

  // 4c. 5 stops: exactly the printed lists, nothing blank, capacity differences only where the client defined them.
  for (const [pack, number] of [["full-auto", "17784"], ["full-semi", "19381"]]) {
    const invoice = invoices.find((i) => i.invoiceNumber === number);
    const quote5 = buildQuote(products, { ...INITIAL_SETTINGS, pack, stops: 5, capacity: "4-6" });
    equal(quote5.incompleteRows.length, 0, `${number}: nothing blank`);
    invoice.rows.forEach((printedRow) => {
      const quoteRow = quote5.rows.find((row) => row.product.id === printedRow.productId);
      equal([quoteRow?.product.id, quoteRow?.quantity], [printedRow.productId, printedRow.printedQuantity], `${number} row ${printedRow.row}: id and quantity exactly as printed`);
    });
    const startupStart = quote5.rows.findIndex((row) => row.product.id.startsWith("P-MOTOR-"));
    equal(quote5.rows.slice(startupStart, startupStart + 4).map((row) => row.product.id), [
      "P-MOTOR-6.1", "P-CONTROL-7.5", "P-LANDING-DOOR", "R020",
    ], `${number}: requested startup opening order`);
    equal(quote5.rows.length, invoice.rows.length + (number === "19381" ? 1 : 0), `${number}: same rows, plus the steel cabin where the PDF omits it`);
  }
  for (const pack of ["rail", "mechanic"]) {
    const rows5 = buildQuote(products, { ...INITIAL_SETTINGS, pack, stops: 5 }).rows;
    equal(rows5.every((r) => r.quantity !== null), true, `${pack}: all 5-stop quantities present`);
  }
  const railRows = buildQuote(products, { ...INITIAL_SETTINGS, pack: "rail", stops: 5 }).rows;
  equal(railRows.map((r) => r.quantity), [7, 7, 22, 22, 44, 44, 105, 50, 60], "Rail package at 5 stops (no cabin)");
  const mech = (capacity, stops = 5) => Object.fromEntries(buildQuote(products, { ...INITIAL_SETTINGS, pack: "mechanic", stops, capacity }).rows.map((r) => [r.product.id, r.quantity]));
  equal([mech("4-6").M001, mech("4-6").M009, mech("4-6").M006, mech("4-6").M011, mech("4-6").M008], [84, 8, 24, 780, 1], "4-6 persons mechanic at 5 stops");
  const m8 = mech("8");
  equal([m8.M001, m8.M009, m8.M006, m8.M011, m8["P-PULLEY-40X5"], m8.M008], [105, 10, 32, 1000, 1, undefined], "8 persons mechanic at 5 stops: 40x5 pulley replaces 40x4");
  equal(m8.M002, mech("4-6").M002, "Items the client did not change keep the list quantity");
  equal(mech("8", 6).M001, 120, "8 persons: 5 x the rope length of every stop count (6 stops: 5 x 24)");
  equal(getPackageProductIds("mechanic", config("8")).includes("M008"), false, "8 persons: no 40x4 pulley");
  equal(getPackageProductIds("mechanic", config()).includes("P-PULLEY-40X5"), false, "4-6 persons: no 40x5 pulley");
  const semi5 = buildQuote(products, { ...INITIAL_SETTINGS, pack: "semi", stops: 5 }).rows.find((r) => r.product.id === "R029");
  const auto5 = buildQuote(products, { ...INITIAL_SETTINGS, pack: "auto", stops: 5 }).rows.find((r) => r.product.id === "R029");
  equal([semi5.quantity, auto5.quantity], [27, 30], "Travelling cable differs between the semi (27) and automatic (30) lists");
  equal(semi5.quantityReference.includes("19381") && auto5.quantityReference.includes("17784"), true, "Quantity reference names the invoice");

  // 4d. Rails: two different types out of T5 / T9 / T16; brackets and clips follow; T9 + T16 merge the rail bolts.
  equal(RAIL_TYPES, ["T5", "T9", "T16.T89", "T16.T90"], "T16 exists only as T16.T89 or T16.T90");
  equal(RAIL_TYPES.map(getRailFamily), ["T5", "T9", "T16", "T16"], "T16.T89 and T16.T90 are the T16 family");
  equal(DEFAULT_RAIL_SELECTION, ["T5", "T9"], "Default rails match the printed lists");
  const railParts = products.filter((p) => p.rail);
  equal(railParts.length, 12, "Rail, bracket and clip exist for T5, T9, T16.T89 and T16.T90");
  equal(byId.has("P-RAIL-T16"), false, "There is no plain T16");
  equal(new Set(railParts.map((p) => p.price)).size >= 4, true, "Rail parts have their own prices");
  for (const kind of ["rail", "bracket", "clip"]) equal(new Set(railParts.filter((p) => p.rail.kind === kind).map((p) => p.price)).size, 4, `${kind}: one different price per type`);
  for (const id of ["P-BRACKET-T16.T89", "P-CLIP-T16.T90", "P-BRACKET-T5", "P-CLIP-T9"]) equal(isBrandSelectable(byId.get(id)), false, `${id}: static row, follows the rail`);
  equal(normalizeRailSelection(["T9", "T9"]), ["T5", "T9"], "Duplicate rails are rejected");
  equal(normalizeRailSelection(["T3", "T9"]), ["T5", "T9"], "Unknown rail type is rejected");
  equal(normalizeRailSelection(["T16", "T9"]), ["T5", "T9"], "Plain T16 is no longer a rail type");
  equal(normalizeRailSelection(undefined), ["T5", "T9"], "Missing selection falls back to the default");
  equal(normalizeRailSelection(["T16.T90", "T5"]), ["T16.T90", "T5"], "A valid selection is kept in order");
  equal(selectRailType(["T5", "T9"], 0, "T9"), ["T9", "T5"], "Choosing the other rail's type swaps instead of repeating");
  equal(selectRailType(["T5", "T9"], 1, "T16.T89"), ["T5", "T16.T89"], "Free type is simply selected");
  equal(getRailChoices(["T5", "T9"], 0), ["T5", "T16.T89", "T16.T90"], "First menu hides the type of the second rail");
  equal(getRailChoices(["T5", "T9"], 1), ["T9", "T16.T89", "T16.T90"], "Second menu hides the type of the first rail");
  const pairs = RAIL_TYPES.flatMap((a) => RAIL_TYPES.filter((b) => b !== a).map((b) => [a, b]));
  equal(pairs.length, 12, "Twelve ordered pairs of two different rails");
  for (const pair of pairs) {
    const [a, b] = pair;
    equal(getRailProductIds(pair), [`P-RAIL-${a}`, `P-RAIL-${b}`, `P-BRACKET-${a}`, `P-BRACKET-${b}`, `P-CLIP-${a}`, `P-CLIP-${b}`], `${a}/${b}: brackets and clips follow the rails`);
    const merged = pair.includes("T9") && pair.some((t) => t.startsWith("T16"));
    equal(shouldMergeRailBolts(pair), merged, `${a}/${b}: bolt merge rule`);
    for (const pack of ["rail", "full-auto", "full-semi"]) for (const capacity of ["4-6", "8"]) {
      const quote = buildQuote(products, { ...INITIAL_SETTINGS, pack, capacity, railTypes: pair, stops: 5 });
      const ids = quote.rows.map((r) => r.product.id);
      equal(new Set(ids).size, ids.length, `${pack}/${a}/${b}: no duplicate row`);
      equal(quote.incompleteRows.length, 0, `${pack}/${a}/${b}: nothing blank at 5 stops`);
      equal(ids.at(-1) === "P-STEEL-CABIN", pack !== "rail", "Steel cabin stays last where the package has it");
      const start = ids.indexOf(`P-RAIL-${a}`);
      equal(ids.slice(start, start + 6), getRailProductIds(pair), `${pack}/${a}/${b}: rail block order`);
      const bolts = ids.filter((id) => id.startsWith("P-RAIL-BOLT"));
      equal(bolts, merged ? ["P-RAIL-BOLT12"] : ["P-RAIL-BOLT12", "P-RAIL-BOLT10", "P-RAIL-BOLT8"], `${pack}/${a}/${b}: rail bolts`);
      equal(ids.at(pack === "rail" ? -1 - bolts.length : -2 - bolts.length), `P-CLIP-${b}`, "Bolts come right after the clips (and before the steel cabin when there is one)");
      const family = pack === "full-semi" ? "semi" : "auto";
      const kinds = family === "semi" ? { rail: 7, bracket: 24, clip: 48 } : { rail: 7, bracket: 22, clip: 44 };
      const bolt = family === "semi" ? [104, 50, 56] : [105, 50, 60];
      for (const row of quote.rows.filter((r) => r.product.rail)) equal(row.quantity, kinds[row.product.rail.kind], `${a}/${b}/${row.product.id}: count follows the kind of part`);
      equal(quote.rows.find((r) => r.product.id === "P-RAIL-BOLT12").quantity, merged ? bolt[0] + bolt[1] + bolt[2] : bolt[0], `${pack}/${a}/${b}: bolt 12 count`);
      const base = buildQuote(products, { ...INITIAL_SETTINGS, pack, capacity, stops: 5 });
      equal(quote.rows.length, base.rows.length - (merged ? 2 : 0), `${pack}/${a}/${b}: two rows less only when bolts merge`);
    }
  }
  const mergedSix = buildQuote(products, { ...INITIAL_SETTINGS, pack: "rail", railTypes: ["T9", "T16.T89"], stops: 6 });
  equal(mergedSix.rows.find((r) => r.product.id === "P-RAIL-BOLT12").quantity, 132 + 60 + 72, "6 stops: the merged bolt 12 is the sum of the printed 132 + 60 + 72");
  const mergedNine = buildQuote(products, { ...INITIAL_SETTINGS, pack: "full-semi", railTypes: ["T16.T90", "T9"], stops: 9 });
  equal(mergedNine.rows.find((r) => r.product.id === "P-RAIL-BOLT12").quantity, 200 + 80 + 104, "9 stops: 200 + 80 + 104");
  const threeStops = (railTypes) => Object.fromEntries(buildQuote(products, { ...INITIAL_SETTINGS, pack: "rail", railTypes, stops: 3 }).rows.map((r) => [r.product.id, r.quantity]));
  equal([threeStops(["T5", "T9"])["P-RAIL-T5"], threeStops(["T5", "T9"])["P-RAIL-T9"]], [8, 5], "3 stops automatic: the printed rail counts differ per type (T5 8, T9 5)");
  equal(threeStops(["T16.T89", "T5"])["P-RAIL-T16.T89"], 5, "T16.T89 follows the T9 count until the client gives its own");
  const priced = { ...INITIAL_SETTINGS, pack: "rail", railTypes: ["T16.T90", "T5"], stops: 5, prices: { "P-RAIL-T16.T90": 111, "P-BRACKET-T16.T90": 22, "P-CLIP-T16.T90": 3 } };
  const pricedRows = Object.fromEntries(buildQuote(products, priced).rows.map((r) => [r.product.id, r.unitPrice]));
  equal([pricedRows["P-RAIL-T16.T90"], pricedRows["P-BRACKET-T16.T90"], pricedRows["P-CLIP-T16.T90"], pricedRows["P-RAIL-T5"]], [111, 22, 3, 1000], "Each rail part has its own editable master price");
  equal(parseSettings({ ...legacy, railTypes: ["T16.T89", "T9"] }).railTypes, ["T16.T89", "T9"], "Rail choice is saved");
  equal(parseSettings({ ...legacy, railTypes: ["T9", "T9"] }).railTypes, ["T5", "T9"], "Saved duplicate rails are repaired");

  // 4e. The 14 new invoices (3, 4, 6, 7, 8, 9, 10 stops): row set and quantities of the full packages equal the printed rows.
  // Only the client's capacity rules (rope 10, serbokosl, krapi 10, weight) may differ from a printed value.
  const RULE_SLOTS = new Set(["M001", "M009", "M006", "M011"]);
  const IGNORED_SLOTS = new Set(["CAM", "MDF"]); // retired mechanical cam, MDF cabin (replaced by the all-steel cabin)
  const printedCounts = { "15675": { M001: 175 } }; // a 4-6 person list that already prints 5 x 35 for rope 10
  for (const invoice of stopInvoices) {
    const pack = invoice.family === "semi" ? "full-semi" : "full-auto";
    const quote = buildQuote(products, { ...INITIAL_SETTINGS, pack, stops: invoice.stops, capacity: invoice.capacity });
    const engine = new Map(quote.rows.map((r) => [r.product.id === "P-PULLEY-40X5" ? "M008" : slotName(standardRow[r.product.id] ?? r.product.id), r]));
    const printedRows = invoice.rows.filter((r) => !IGNORED_SLOTS.has(r.slot));
    equal([...engine.keys()].sort(), [...new Set([...printedRows.map((r) => r.slot), "CABIN"])].sort(), `${invoice.invoiceNumber}: the package has exactly the printed rows (plus the all-steel cabin)`);
    for (const printedRow of printedRows) {
      if (["MOTOR", "CONTROL", "CABIN"].includes(printedRow.slot)) continue;
      const row = engine.get(printedRow.slot);
      const printed = printedRow.printedQuantity;
      if (RULE_SLOTS.has(printedRow.slot) && row.quantity !== printed) {
        equal(printedRow.slot !== "M001" || invoice.invoiceNumber in printedCounts, true, `${invoice.invoiceNumber}/${printedRow.slot}: only a client rule may replace a printed count`);
        continue;
      }
      equal(row.quantity, printed, `${invoice.invoiceNumber}/${printedRow.slot}: printed ${printedRow.printedName}`);
    }
    equal(engine.get("CABIN").quantity, 1, `${invoice.invoiceNumber}: one all-steel cabin`);
    equal(quote.rows.find((r) => r.product.id === "R022" || r.product.id.startsWith("P-CAB-BTN")).product.brands.every((brand) => brand.split(" ").includes(String(invoice.stops))), true, `${invoice.invoiceNumber}: the cabin button is the one of this stop count`);
  }
  equal(printedCounts["15675"].M001, 5 * 35, "The 9-stop semi list prints 5 x 35");
  const nine = (family) => buildQuote(products, { ...INITIAL_SETTINGS, pack: family === "semi" ? "full-semi" : "full-auto", stops: 9 }).rows.map((r) => r.product.name);
  equal([nine("auto").includes("شستی طبقه آذرتابش پلکسی طلایی نور آبی"), nine("semi").includes("شستی طبقه آذرتابش پلکسی طلایی نور قرمز")], [true, true], "9 stops: gold floor buttons (blue light automatic, red light semi-automatic)");
  equal([nine("auto").includes("شستی کابین"), byId.get("P-CAB-BTN-9").brands[1]], [true, "آذرتابش 9 دومتری طلایی"], "9 stops: two-metre cabin button, Azartabesh is the gold one");

  // 4f. Gearless: its own filter rules, package menu, default rails and startup replacements.
  equal(GEARLESS_CAPACITIES, ["8", "13"], "Gearless offers only 8 and 13 persons");
  equal(GEARLESS_PACKAGE_OPTIONS.map((option) => option.label), [
    "ریل",
    "مکانیک و راه اندازی گیرلس دیسکی یک به یک تمام اتومات",
    "مکانیک و راه اندازی گیرلس دیسکی دو به یک تمام اتومات",
    "مکانیک و راه اندازی گیرلس بشکه ای (MRL) تمام اتومات",
    "صفرتاصد گیرلس دیسکی یک به یک تمام اتومات",
    "صفرتاصد گیرلس دیسکی دو به یک تمام اتومات",
    "صفرتاصد گیرلس بشکه ای (MRL) تمام اتومات",
  ], "Gearless package labels are the client's exact strings");
  const fiveOptions = ["rail", "gearless-mech-2to1-auto", "gearless-mech-mrl-auto", "gearless-full-2to1-auto", "gearless-full-mrl-auto"];
  const sevenOptions = [
    "rail", "gearless-mech-1to1-auto", "gearless-mech-2to1-auto", "gearless-mech-mrl-auto",
    "gearless-full-1to1-auto", "gearless-full-2to1-auto", "gearless-full-mrl-auto",
  ];
  equal(getGearlessPackages("13", 5), fiveOptions, "13 persons: five packages, no 1-to-1");
  equal(getGearlessPackages("8", 8), sevenOptions, "8 persons up to 8 stops: all seven packages");
  for (const stops of [9, 10, 11, 12]) equal(getGearlessPackages("8", stops), fiveOptions, `8 persons at ${stops} stops: no 1-to-1`);
  equal(getGearlessPackageOptions("13", 5).map((option) => option.value), fiveOptions, "The menu hides the unavailable packages");
  equal(correctGearlessPackage("gearless-mech-1to1-auto", "13", 5), "gearless-mech-2to1-auto", "Lost 1-to-1 mechanic falls back to 2-to-1");
  equal(correctGearlessPackage("gearless-full-1to1-auto", "8", 9), "gearless-full-2to1-auto", "Lost 1-to-1 full falls back to 2-to-1");
  equal(correctGearlessPackage("rail", "13", 12), "rail", "Rail stays rail");
  equal(rulesCapacity("13"), "8", "Capacity 13 temporarily uses the 8-person rules");
  equal(getGearlessRailDefault("8", 8), ["T5", "T9"], "Gearless up to 8 stops keeps the gearbox rail default");
  for (const [capacity, stops] of [["8", 9], ["8", 12], ["13", 4]]) equal(getGearlessRailDefault(capacity, stops), ["T9", "T16.T90"], `${capacity}/${stops}: gearless rail default T9 + T16.T90`);
  const gearboxStays = switchMotor({ ...INITIAL_SETTINGS, stops: 10, capacity: "8" }, "gearbox");
  equal([gearboxStays.capacity, gearboxStays.stops, gearboxStays.pack], ["8", 10, "full-auto"], "Gearbox keeps its own limits");
  const toGearless = switchMotor(INITIAL_SETTINGS, "gearless");
  equal([toGearless.capacity, toGearless.stops, toGearless.pack, toGearless.railTypes], ["8", 5, "gearless-full-1to1-auto", ["T5", "T9"]], "Gearbox full package maps to the gearless full 1-to-1 package");
  const toGearbox = switchMotor({ ...INITIAL_SETTINGS, motor: "gearless", capacity: "13", stops: 11, pack: "gearless-full-2to1-auto" }, "gearbox");
  equal([toGearbox.capacity, toGearbox.stops, toGearbox.pack], ["8", 10, "full-auto"], "Back to gearbox: 13 becomes 8, 11 stops clamps to 10");
  const cap13 = changeCapacity({ ...INITIAL_SETTINGS, motor: "gearless", stops: 5, pack: "gearless-full-1to1-auto" }, "13");
  equal([cap13.pack, cap13.railTypes], ["gearless-full-2to1-auto", ["T9", "T16.T90"]], "Changing to 13 persons repairs the package and sets the gearless rails");
  const stops9 = changeStops({ ...INITIAL_SETTINGS, motor: "gearless", pack: "gearless-mech-1to1-auto", stops: 8 }, 9);
  equal([stops9.pack, stops9.railTypes], ["gearless-mech-2to1-auto", ["T9", "T16.T90"]], "Passing 8 stops repairs the package and sets the gearless rails");
  equal(changeStops({ ...INITIAL_SETTINGS, motor: "gearless", stops: 7 }, 8).railTypes, ["T5", "T9"], "Gearless at 8 stops still starts with T5 + T9");
  const gearlessQuote = (pack, capacity, stops) => buildQuote(products, { ...INITIAL_SETTINGS, motor: "gearless", pack, capacity, stops, railTypes: getGearlessRailDefault(capacity, stops) });
  for (const pack of GEARLESS_PACKAGE_OPTIONS.map((option) => option.value)) for (const capacity of GEARLESS_CAPACITIES) for (const stops of [4, 8, 9, 11, 12]) {
    const quote = gearlessQuote(pack, capacity, stops);
    const ids = quote.rows.map((row) => row.product.id);
    equal(ids.includes("R036"), false, `${pack}/${capacity}/${stops}: no three-piece guard pack`);
    equal(quote.incompleteRows.length, 0, `${pack}/${capacity}/${stops}: nothing blank`);
    if (pack === "rail") continue;
    const signs = pack.includes("mrl") ? "P-GL-SIGNS-MRL" : "P-GL-SIGNS-DISK";
    equal(ids.includes(signs), true, `${pack}: the ${pack.includes("mrl") ? "MRL" : "disk"} signs`);
    const buffer = capacity === "13" ? "P-GL-BUFFER-3T" : "P-GL-BUFFER-2T";
    equal(ids.includes(buffer), true, `${pack}/${capacity}: the ${capacity === "13" ? "3" : "2"} ton hydraulic buffer`);
    equal([byId.get(buffer).brands, byId.get(buffer).brandPrices], [["فراز لطفی", "هیدروفرکو"], { "فراز لطفی": 1000, "هیدروفرکو": 2000 }], `${buffer}: two brands with their own prices`);
    equal(quote.rows.find((row) => row.product.id === buffer).quantity, 2, `${pack}/${capacity}/${stops}: buffer keeps the printed count`);
    equal(quote.rows.find((row) => row.product.id === signs).quantity, 1, `${pack}/${capacity}/${stops}: signs keep the printed count`);
  }
  for (const pack of ["gearless-full-2to1-auto", "gearless-mech-2to1-auto"]) {
    const eight = gearlessQuote(pack, "8", 5);
    const thirteen = gearlessQuote(pack, "13", 5);
    const nonRail = (quote) => quote.rows.filter((row) => row.product.group !== "rail");
    const sameSlot = (row) => (row.product.id.startsWith("P-GL-BUFFER-") ? "R003" : row.product.id);
    equal(nonRail(thirteen).map(sameSlot), nonRail(eight).map(sameSlot), `${pack}: capacity 13 has the same non-rail rows as 8 (buffer model and rails differ)`);
    equal(nonRail(thirteen).map((row) => row.quantity), nonRail(eight).map((row) => row.quantity), `${pack}: capacity 13 has the same quantities as 8`);

  }
  for (const stops of [11, 12]) {
    const invoice = stopInvoices.find((entry) => entry.stops === stops);
    const quote = gearlessQuote("gearless-full-2to1-auto", "8", stops);
    equal([invoice.rows.length, quote.rows.length], [57, 55], `${stops} stops: 57 printed rows, 55 gearless rows (R036 removed, T9 + T16 bolts merged, cabin added)`);
    equal(quote.rows.find((row) => row.product.id === "P-CAB-BTN-" + stops).product.brands.every((brand) => brand.split(" ").includes(String(stops))), true, `${stops} stops: the cabin button of that stop count`);
  }
  for (const { value: pack } of GEARBOX_PACKAGE_OPTIONS) for (const stops of GEARBOX_STOPS) for (const capacity of ["4-6", "8"]) {
    const ids = getPackageProductIds(pack, config(capacity, stops));
    equal(ids.some((id) => id.startsWith("P-GL-")), false, `${pack}/${stops}: gearbox never shows a gearless product`);
  }

  // 5. Real persistence functions, with mocked storage/IPC (not a native Rust test).
  const values = new Map();
  global.localStorage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  await persistence.saveSettings(migrated);
  equal(await persistence.loadSettings(), migrated, "Browser state round trip");
  for (const version of [1, 2]) {
    equal(await persistence.readBackup({ text: async () => JSON.stringify({ version, state: legacy }) }), migrated, `Backup version ${version}`);
  }
  await assert.rejects(() => persistence.readBackup({ text: async () => JSON.stringify({ version: 99, state: legacy }) })); assertions += 1;
  const mockFolder = path.join(temp, "node_modules/@tauri-apps/api");
  fs.mkdirSync(mockFolder, { recursive: true });
  fs.writeFileSync(path.join(mockFolder, "core.js"), `exports.invoke = async (command, args) => { global.__calls.push({command, args}); if(command === 'save_state') await new Promise(r => setTimeout(r, 2)); };`);
  global.__calls = [];
  global.window = { __TAURI_INTERNALS__: {} };
  await Promise.all([persistence.saveSettings({ ...migrated, customer: "first" }), persistence.saveSettings({ ...migrated, customer: "second" })]);
  equal(global.__calls.map((call) => JSON.parse(call.args.payload).customer), ["first", "second"], "Serialized SQLite saves preserve ordering");
  const settingsWithBrand = { ...INITIAL_SETTINGS, stops: 6, brands: { "P-MOTOR-6.1": "ABB" } };
  const brandQuote = buildQuote(products, settingsWithBrand);
  await persistence.saveQuote(settingsWithBrand, brandQuote);
  const payload = JSON.parse(global.__calls.at(-1).args.payload);
  equal(payload.rows.find((p) => p.id === "P-MOTOR-6.1").brand, "ABB", "Selected brand stored with quote snapshot");
  equal(payload.rows.find((p) => p.id === "M001").quantitySource, "invoice", "Quantity provenance stored with quote");

  console.log(`PASS: ${assertions} assertions; ${combinations} configurations; 248 source formulas; 364 PDF row mappings.`);
  console.log("Test scope: pricing, source tables, BOM families, state migrations, mocked persistence. Native Windows/PDF rendering not tested here.");
}

run().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => {
  fs.rmSync(temp, { recursive: true, force: true });
});

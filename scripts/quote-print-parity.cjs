/*
 * Print layout acceptance harness.
 *
 * Drives the real app in a Chromium (Chrome or Edge, found on the machine) and checks:
 *  - every product row is exactly one line, and no name is wider than its pill;
 *  - every sheet keeps its content above the bottom limit, with no overlapping blocks;
 *  - the startup section never needs more than two sheets (all packages, stops, capacities);
 *  - the exported PDF is the same document as the preview, page by page: the preview sheet
 *    is screenshot, the PDF page is decoded from the file, and both are compared pixel by
 *    pixel; a sheet whose row heights differ after the export markup is cloned is a failure.
 *
 * Run it against a dev server:  node scripts/quote-print-parity.cjs --url=http://localhost:3123
 * Set CHROME_PATH to use a specific browser. Nothing is written outside the temp folder.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const hit = args.find((item) => item.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};

const URL_BASE = argValue("url", "http://localhost:3123");
/** all (default), layout (sheets only, no PDF) or parity (preview vs PDF only). */
const ONLY = argValue("only", "all");
const PORT = Number(argValue("port", "9333"));
const PIXEL_LIMIT = 0.005; // 0.5 % of the sheet
const CHANNEL_TOLERANCE = 40;
/** Both sheets are compared at 1 px per CSS px (the document's own resolution). */
const COMPARE_WIDTH = 794;
const COMPARE_HEIGHT = 1123;

const BROWSERS = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);

const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), "quote-parity-"));
const DOWNLOADS = path.join(TEMP, "downloads");
fs.mkdirSync(DOWNLOADS, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function browserPath() {
  const found = BROWSERS.find((candidate) => fs.existsSync(candidate));
  if (!found) throw new Error("No Chromium browser found. Set CHROME_PATH.");
  return found;
}

async function launch() {
  const profile = fs.mkdtempSync(path.join(TEMP, "profile-"));
  const child = spawn(
    browserPath(),
    [
      "--headless=new",
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "--window-size=1200,1400",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  for (let attempt = 0; attempt < 150; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (response.ok) return child;
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  throw new Error("The browser did not start");
}

async function openTab() {
  const response = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent("about:blank")}`, {
    method: "PUT",
  });
  const info = await response.json();
  const socket = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(JSON.stringify(message.error)));
    else resolve(message.result);
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? "evaluate failed");
    }
    return result.result.value;
  }
  return { send, evaluate, close: () => socket.close() };
}

/* ---------------------------------------------------------------- app driving */

const settingsFor = (pack, stops, capacity) => ({
  schemaVersion: 2,
  motor: "gearbox",
  stops,
  capacity,
  pack,
  railTypes: ["T5", "T9"],
  prices: {},
  previousPrices: {},
  quantities: {},
  brands: {},
  excluded: [],
  customer: "مشتری آزمایشی",
  customerPhone: "09120000000",
  quoteNumber: "1234",
});

async function openQuote(tab, settings) {
  await tab.evaluate(`localStorage.setItem("bollourian-state", ${JSON.stringify(JSON.stringify(settings))}); location.reload(); 1`);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    await sleep(200);
    const ready = await tab.evaluate(`(() => {
      const button = Array.from(document.querySelectorAll("button")).find((item) => (item.textContent || "").trim() === "خروجی PDF");
      return Boolean(button && !button.disabled);
    })()`);
    if (ready) break;
  }
  const clicked = await tab.evaluate(`(() => {
    const button = Array.from(document.querySelectorAll("button")).find((item) => (item.textContent || "").trim() === "خروجی PDF");
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert.ok(clicked, "the preview button exists");
  for (let attempt = 0; attempt < 100; attempt += 1) {
    await sleep(200);
    const pages = await tab.evaluate(
      `document.querySelectorAll('[role="dialog"] [data-quote-page]').length`,
    );
    if (pages > 0) {
      await tab.evaluate(`document.fonts.ready.then(() => true)`);
      await sleep(400);
      return pages;
    }
  }
  throw new Error("The preview did not open");
}

/** Everything the layout promises, measured on the live preview DOM. */
const INSPECT = `(() => {
  const dialog = document.querySelector('[role="dialog"]');
  const pages = Array.from(dialog.querySelectorAll("[data-quote-page]"));
  const LIMIT = 1064;
  const names = new Set();
  const pageReport = pages.map((page) => {
    const rows = Array.from(page.querySelectorAll("[data-quote-row]"));
    const heights = rows.map((row) => Math.round(row.getBoundingClientRect().height * 10) / 10);
    const boxes = rows.map((row) => {
      const fit = row.querySelector("[data-quote-fit]");
      const line = row.querySelector("[data-quote-fit-text]");
      const top = row.getBoundingClientRect().top;
      return {
        id: row.dataset.quoteRow,
        top: Math.round(top * 10) / 10,
        height: Math.round(row.getBoundingClientRect().height * 10) / 10,
        name: (fit?.textContent || "").trim(),
        nameWidth: line ? Math.round(line.getBoundingClientRect().width * 10) / 10 : 0,
        boxWidth: fit ? Math.round(fit.clientWidth * 10) / 10 : 0,
        lineBoxes: line ? line.getClientRects().length : 0,
        font: fit ? parseFloat(getComputedStyle(fit).fontSize) : 0,
      };
    });
    for (const box of boxes) names.add(box.name);
    const extras = Array.from(page.querySelectorAll("[data-quote-section-subtotal], [data-quote-totals], [data-quote-fields], [data-quote-customer]"))
      .map((node) => ({ kind: node.getAttribute("data-quote-section-subtotal") !== null ? "subtotal" : node.dataset.quoteTotals !== undefined ? "totals" : node.dataset.quoteFields !== undefined ? "fields" : "customer", bottom: Math.round((node.getBoundingClientRect().bottom - page.getBoundingClientRect().top) * 10) / 10 }));
    const contentBottom = Math.max(...rows.map((row) => row.getBoundingClientRect().top - page.getBoundingClientRect().top + row.getBoundingClientRect().height), 0);
    return {
      index: pages.indexOf(page),
      rows: boxes,
      heights: Array.from(new Set(heights)),
      titles: Array.from(page.querySelectorAll("[data-quote-section-title]")).map((node) => node.textContent.trim()),
      subtotals: Array.from(page.querySelectorAll("[data-quote-section-subtotal]")).map((node) => node.textContent.trim().slice(0, 30)),
      hasTotals: Boolean(page.querySelector("[data-quote-totals]")),
      hasFields: Boolean(page.querySelector("[data-quote-fields]")),
      extras,
      contentBottom: Math.round(contentBottom * 10) / 10,
      limit: LIMIT,
      sectionLabels: Array.from(page.querySelectorAll("[data-quote-section-title]")).length,
    };
  });

  // The info block of page 1 must sit on the table columns.
  const fieldPage = pages.find((page) => page.querySelector("[data-quote-fields]"));
  const fields = fieldPage ? (() => {
    const sheet = fieldPage.getBoundingClientRect();
    const box = fieldPage.querySelector("[data-quote-fields]");
    const list = Array.from(box.children).map((field) => {
      const rect = field.getBoundingClientRect();
      const label = field.querySelector("dt").getBoundingClientRect();
      return {
        left: Math.round((rect.left - sheet.left) * 10) / 10,
        right: Math.round((rect.right - sheet.left) * 10) / 10,
        width: Math.round(rect.width * 10) / 10,
        height: Math.round(rect.height * 10) / 10,
        top: Math.round((rect.top - sheet.top) * 10) / 10,
        labelWidth: Math.round(label.width * 10) / 10,
        labelRight: Math.round((label.right - sheet.left) * 10) / 10,
      };
    });
    return { rowGap: Math.round((list[2].top - list[0].top - list[0].height) * 10) / 10, fields: list };
  })() : null;
  // The hidden measuring copy and the print-only copy must render the same sizes.
  const previewFonts = new Map();
  for (const page of pageReport) for (const row of page.rows) previewFonts.set(row.name, row.font);
  const measureRoot = document.querySelector("[data-quote-measure]");
  let copyFontMismatch = 0;
  if (measureRoot) {
    for (const span of Array.from(measureRoot.querySelectorAll("[data-quote-fit]"))) {
      const name = (span.textContent || "").trim();
      const font = parseFloat(getComputedStyle(span).fontSize);
      const preview = previewFonts.get(name);
      if (preview !== undefined && Math.abs(preview - font) > 0.01) copyFontMismatch += 1;
    }
  }
  const ratios = pageReport.flatMap((page) => page.rows.map((row) => (row.boxWidth ? row.nameWidth / row.boxWidth : 0)));
  return {
    maxRatio: Math.max(...ratios),
    // Every name keeps the 4 % margin, unless it already sits at the smallest font.
    tightNames: pageReport.flatMap((page) => page.rows
      .filter((row) => row.boxWidth > 0 && row.nameWidth > row.boxWidth * 0.96 && row.font > 9)
      .map((row) => "p" + (page.index + 1) + " " + row.name)),
    fields,
    copyFontMismatch,
    printPages: document.querySelectorAll('section[aria-label="نسخه چاپی پیش‌فاکتور"] [data-quote-page]').length,
    minFont: Math.min(...pageReport.flatMap((page) => page.rows.map((row) => row.font))),
    pageCount: pages.length,
    distinctNames: names.size,
    longestName: Array.from(names).sort((a, b) => b.length - a.length)[0] || "",
    pageReport,
    startupPages: pageReport.filter((page) => page.titles.some((title) => title.includes("راه‌اندازی") || title.includes("راه اندازی"))).length,
    rowHeightsByPage: pageReport.map((page) => page.heights),
  };
})()`;

function checkInspection(label, report, pack) {
  const problems = [];
  const startupOnly = pack === "auto" || pack === "semi";
  const totalsPages = report.pageReport.filter((page) => page.hasTotals).length;
  if (startupOnly && totalsPages !== 0)
    problems.push(`${label}: a single-section quote must not print the totals pills (${totalsPages} page(s) do)`);
  if (!startupOnly && totalsPages !== 1)
    problems.push(`${label}: the totals block appears on ${totalsPages} pages (expected 1)`);
  const startupWithSubtotal = report.pageReport.filter(
    (page) => page.titles.some((title) => title.includes("راه‌اندازی") || title.includes("راه اندازی")) && page.subtotals.length > 0,
  ).length;
  if (report.startupPages > 0 && startupWithSubtotal !== 1)
    problems.push(`${label}: the startup subtotal appears on ${startupWithSubtotal} startup pages (expected 1)`);
  if (report.fields) {
    const [right, left] = report.fields.fields;
    // Design: the right column is the description column, the left one ends at the quantity column.
    if (Math.abs(right.right - 749) > 3) problems.push(`${label}: right field ends at ${right.right} (749)`);
    if (Math.abs(right.width - 289) > 3) problems.push(`${label}: right field is ${right.width} wide (289)`);
    if (Math.abs(left.left - 45) > 3) problems.push(`${label}: left field starts at ${left.left} (45)`);
    if (Math.abs(left.right - 449) > 3) problems.push(`${label}: left field ends at ${left.right} (449)`);
    if (Math.abs(report.fields.rowGap - 17) > 1.5) problems.push(`${label}: field row gap ${report.fields.rowGap} (17)`);
    for (const field of report.fields.fields) {
      if (Math.abs(field.height - 36.5) > 1) problems.push(`${label}: field height ${field.height} (36.5)`);
      if (Math.abs(field.labelWidth - 126) > 3) problems.push(`${label}: label pill ${field.labelWidth} wide (126)`);
      if (Math.abs(field.labelRight - field.right) > 1.5) problems.push(`${label}: label pill is not at the field's right edge`);
    }
  }
  if (report.tightNames.length) problems.push(`${label}: ${report.tightNames.length} names leave no safety margin (${report.tightNames[0]})`);
  if (report.copyFontMismatch) problems.push(`${label}: ${report.copyFontMismatch} names have another size in the measuring copy`);
  if (report.printPages !== report.pageCount) problems.push(`${label}: the print copy has ${report.printPages} sheets, the preview ${report.pageCount}`);
  for (const page of report.pageReport) {
    for (const row of page.rows) {
      if (row.lineBoxes > 1) problems.push(`${label} p${page.index + 1}: "${row.name}" has ${row.lineBoxes} line boxes`);
      if (row.nameWidth > row.boxWidth + 0.5)
        problems.push(`${label} p${page.index + 1}: "${row.name}" is ${row.nameWidth}px in a ${row.boxWidth}px box`);
      if (row.font < 9) problems.push(`${label} p${page.index + 1}: "${row.name}" font ${row.font}px`);
      if (row.height > 36) problems.push(`${label} p${page.index + 1}: row height ${row.height}px`);
    }
    if (page.contentBottom > page.limit + 0.5)
      problems.push(`${label} p${page.index + 1}: content ends at ${page.contentBottom}px (limit ${page.limit})`);
    const sorted = [...page.rows].sort((a, b) => a.top - b.top);
    for (let index = 1; index < sorted.length; index += 1) {
      if (sorted[index].top < sorted[index - 1].top + sorted[index - 1].height - 0.5)
        problems.push(`${label} p${page.index + 1}: rows overlap at ${sorted[index].id}`);
    }
    if (page.heights.length > 1)
      problems.push(`${label} p${page.index + 1}: mixed row heights ${page.heights.join(", ")}`);
  }
  return problems;
}

/* ------------------------------------------------------------- PDF comparison */

function pdfJpegs(bytes) {
  const images = [];
  let index = 0;
  while (true) {
    const start = bytes.indexOf("stream", index);
    if (start < 0) break;
    const end = bytes.indexOf("endstream", start);
    if (end < 0) break;
    let from = start + 6;
    if (bytes[from] === 13) from += 1;
    if (bytes[from] === 10) from += 1;
    const data = bytes.subarray(from, end);
    if (data[0] === 0xff && data[1] === 0xd8) images.push(data);
    index = end + 9;
  }
  return images;
}

async function exportPdf(tab) {
  for (const file of fs.readdirSync(DOWNLOADS)) fs.rmSync(path.join(DOWNLOADS, file), { force: true });
  await tab.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: DOWNLOADS });
  const clicked = await tab.evaluate(`(() => {
    const button = Array.from(document.querySelectorAll("button")).find((item) => (item.textContent || "").trim() === "ذخیره PDF");
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert.ok(clicked, "the PDF button exists");
  for (let attempt = 0; attempt < 300; attempt += 1) {
    await sleep(200);
    const files = fs.readdirSync(DOWNLOADS).filter((file) => file.endsWith(".pdf"));
    if (!files.length) continue;
    const file = path.join(DOWNLOADS, files[0]);
    const size = fs.statSync(file).size;
    if (size > 1000) return file;
  }
  throw new Error("The PDF was not downloaded");
}

/** Screenshot each preview sheet at 2x, and compare it with its PDF page. */
async function comparePdf(tab, pdfPath) {
  const images = pdfJpegs(fs.readFileSync(pdfPath));
  const pageCount = await tab.evaluate(
    `document.querySelectorAll('[role="dialog"] [data-quote-page]').length`,
  );
  const metrics = await tab.evaluate(
    `Array.from({ length: ${pageCount} }, (_, index) => { const page = document.querySelectorAll('[role="dialog"] [data-quote-page]')[index]; page.scrollIntoView({ block: "center" }); const box = page.getBoundingClientRect(); return { x: box.left, y: box.top, width: box.width, height: box.height }; })`,
  );
  const diffs = [];
  const screenshots = [];
  for (let index = 0; index < metrics.length; index += 1) {
    // Each sheet is scrolled into the viewport first: the preview lives in a scroll box,
    // and a sheet that is not painted cannot be compared.
    const box = await tab.evaluate(`(() => {
      const page = document.querySelectorAll('[role="dialog"] [data-quote-page]')[${index}];
      page.scrollIntoView({ block: "center" });
      const rect = page.getBoundingClientRect();
      return { x: rect.left, y: rect.top, width: rect.width, height: rect.height, innerHeight: window.innerHeight };
    })()`);
    await sleep(250);
    assert.ok(
      box.y >= 0 && box.y + box.height <= box.innerHeight + 1,
      `sheet ${index + 1} must fit the viewport to be captured (y ${box.y}, height ${box.height}, viewport ${box.innerHeight})`,
    );
    const shot = await tab.send("Page.captureScreenshot", {
      format: "png",
      clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale: 2 },
    });
    const pdfPage = images[index];
    if (!pdfPage) {
      diffs.push({ page: index + 1, difference: 1, note: "missing PDF page" });
      continue;
    }
    screenshots[index] = shot.data;
    const result = await tab.evaluate(`(async () => {
      const load = (source) => new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = source;
      });
      const screenshot = await load("data:image/png;base64,${shot.data}");
      const pdfPage = await load("data:image/jpeg;base64,${Buffer.from(pdfPage).toString("base64")}");
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const draw = (image, width, height) => {
        canvas.width = width; canvas.height = height;
        context.fillStyle = "#fff"; context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        const data = context.getImageData(0, 0, width, height).data;
        const gray = new Uint8Array(width * height);
        for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
          gray[p] = Math.round((data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000);
        }
        return gray;
      };
      /** Share of pixels whose colour differs with no tolerance for a shift. */
      const plain = (width, height) => {
        const left = draw(screenshot, width, height);
        const right = draw(pdfPage, width, height);
        let different = 0;
        for (let i = 0; i < left.length; i += 1) {
          if (Math.abs(left[i] - right[i]) > ${CHANNEL_TOLERANCE}) different += 1;
        }
        return different / (width * height);
      };
      // Text drawn at two raster scales has the same box but a different antialiasing
      // phase, so a pixel is accepted when any pixel within 1 px in the other sheet has
      // its colour. A moved, resized or missing block still differs.
      const shifted = (width, height) => {
        const left = draw(screenshot, width, height);
        const right = draw(pdfPage, width, height);
        let different = 0;
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            const value = left[y * width + x];
            let best = 255;
            for (let dy = -1; dy <= 1 && best > ${CHANNEL_TOLERANCE}; dy += 1) {
              const row = y + dy;
              if (row < 0 || row >= height) continue;
              for (let dx = -1; dx <= 1; dx += 1) {
                const column = x + dx;
                if (column < 0 || column >= width) continue;
                const difference = Math.abs(value - right[row * width + column]);
                if (difference < best) best = difference;
                if (best <= ${CHANNEL_TOLERANCE}) break;
              }
            }
            if (best > ${CHANNEL_TOLERANCE}) different += 1;
          }
        }
        return different / (width * height);
      };
      // A 3x3 average removes the antialiasing phase of the two rasterizations; the
      // position and the size of every block stay where they are.
      const blur = (gray, width, height) => {
        const out = new Uint8Array(gray.length);
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            let sum = 0, count = 0;
            for (let dy = -1; dy <= 1; dy += 1) {
              const row = y + dy;
              if (row < 0 || row >= height) continue;
              for (let dx = -1; dx <= 1; dx += 1) {
                const column = x + dx;
                if (column < 0 || column >= width) continue;
                sum += gray[row * width + column];
                count += 1;
              }
            }
            out[y * width + x] = Math.round(sum / count);
          }
        }
        return out;
      };
      const blurred = (width, height) => {
        const left = blur(draw(screenshot, width, height), width, height);
        const right = blur(draw(pdfPage, width, height), width, height);
        let different = 0;
        for (let i = 0; i < left.length; i += 1) {
          if (Math.abs(left[i] - right[i]) > ${CHANNEL_TOLERANCE}) different += 1;
        }
        return different / (width * height);
      };
      return {
        difference: blurred(${COMPARE_WIDTH}, ${COMPARE_HEIGHT}),
        plain: plain(${COMPARE_WIDTH}, ${COMPARE_HEIGHT}),
        shifted: shifted(${COMPARE_WIDTH}, ${COMPARE_HEIGHT}),
      };
    })()`);
    diffs.push({ page: index + 1, ...result, pdfPages: images.length, previewPages: pageCount });
  }

  // Control: two different sheets must not compare as equal, or the metric proves nothing.
  if (screenshots.length > 1 && images.length > 1) {
    diffs[0].control = await tab.evaluate(`(async () => {
      const load = (source) => new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = source;
      });
      const other = await load("data:image/png;base64,${screenshots[1]}");
      const first = await load("data:image/jpeg;base64,${Buffer.from(images[0]).toString("base64")}");
      const width = ${COMPARE_WIDTH}, height = ${COMPARE_HEIGHT};
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const grayOf = (image) => {
        canvas.width = width; canvas.height = height;
        context.fillStyle = "#fff"; context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        const data = context.getImageData(0, 0, width, height).data;
        const out = new Uint8Array(width * height);
        for (let i = 0, p = 0; i < data.length; i += 4, p += 1) out[p] = Math.round((data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000);
        return out;
      };
      const blur = (gray) => {
        const out = new Uint8Array(gray.length);
        for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
          let sum = 0, count = 0;
          for (let dy = -1; dy <= 1; dy += 1) {
            const row = y + dy; if (row < 0 || row >= height) continue;
            for (let dx = -1; dx <= 1; dx += 1) {
              const column = x + dx; if (column < 0 || column >= width) continue;
              sum += gray[row * width + column]; count += 1;
            }
          }
          out[y * width + x] = Math.round(sum / count);
        }
        return out;
      };
      const left = blur(grayOf(other));
      const right = blur(grayOf(first));
      let different = 0;
      for (let i = 0; i < left.length; i += 1) if (Math.abs(left[i] - right[i]) > ${CHANNEL_TOLERANCE}) different += 1;
      return different / (width * height);
    })()`);
  }
  return diffs;
}

/** Row heights of the preview vs the markup the PDF exporter builds (same clone code). */
const CLONE_CHECK = `(() => {
  const BREAK = new Set(["overflow-wrap","word-break","word-wrap","hyphens","line-break","text-wrap","text-wrap-mode","text-wrap-style"]);
  const pages = Array.from(document.querySelectorAll('[role="dialog"] [data-quote-page]'));
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-100000px;top:0;width:794px;";
  document.body.appendChild(host);
  const results = [];
  pages.forEach((page, index) => {
    const clone = page.cloneNode(true);
    const inline = (source, target) => {
      if (source instanceof HTMLElement || source instanceof SVGElement) {
        const computed = getComputedStyle(source);
        let css = "";
        for (let i = 0; i < computed.length; i += 1) {
          const name = computed[i];
          if (BREAK.has(name)) continue;
          css += name + ":" + computed.getPropertyValue(name) + ";";
        }
        target.setAttribute("style", css);
      }
      for (let i = 0; i < source.children.length; i += 1) inline(source.children[i], target.children[i]);
    };
    inline(page, clone);
    host.appendChild(clone);
    const live = Array.from(page.querySelectorAll("[data-quote-row]"));
    const copy = Array.from(clone.querySelectorAll("[data-quote-row]"));
    const rows = live.map((row, i) => ({
      id: row.dataset.quoteRow,
      live: Math.round(row.getBoundingClientRect().height * 10) / 10,
      clone: copy[i] ? Math.round(copy[i].getBoundingClientRect().height * 10) / 10 : null,
    }));
    results.push({ page: index + 1, rows });
    host.removeChild(clone);
  });
  host.remove();
  return results;
})()`;

/* ---------------------------------------------------------------- the run */

const STARTUP_PACKAGES = ["auto", "semi", "mech-auto", "mech-semi", "full-auto", "full-semi"];
const LAYOUT_CASES = STARTUP_PACKAGES.flatMap((pack) =>
  [3, 5, 8, 10].flatMap((stops) => ["4-6", "8"].map((capacity) => ({ pack, stops, capacity }))),
);
const PARITY_CASES = [
  { pack: "full-auto", stops: 5, capacity: "8" },
  { pack: "full-semi", stops: 10, capacity: "8" },
  { pack: "mech-semi", stops: 10, capacity: "8" },
  { pack: "auto", stops: 5, capacity: "8" },
  { pack: "rail", stops: 5, capacity: "8" },
];

async function main() {
  const child = await launch();
  const tab = await openTab();
  const problems = [];
  const summary = [];
  let firstFields = null;
  try {
    await tab.send("Page.enable");
    await tab.send("Emulation.setDeviceMetricsOverride", {
      width: 1200,
      height: 1400,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await tab.send("Page.navigate", { url: URL_BASE });
    await sleep(2500);

    const layoutCases = ONLY === "parity" ? [] : LAYOUT_CASES;
    for (const { pack, stops, capacity } of layoutCases) {
      const label = `${pack}/${stops}/${capacity}`;
      await openQuote(tab, settingsFor(pack, stops, capacity));
      const report = await tab.evaluate(INSPECT);
      problems.push(...checkInspection(label, report, pack));
      if (report.startupPages > 2) problems.push(`${label}: ${report.startupPages} startup pages`);
      const names = report.pageReport.flatMap((page) => page.rows.map((row) => row.name));
      const longest = names.sort((a, b) => b.length - a.length)[0];
      summary.push({
        case: label,
        pages: report.pageCount,
        startup: report.startupPages,
        heights: report.rowHeightsByPage.map((heights) => heights.join("/")).join(" | "),
        minFont: report.minFont,
        maxNameRatio: (report.maxRatio * 100).toFixed(1) + "%",
        longest,
      });
      if (!firstFields && report.fields) firstFields = { case: label, ...report.fields };
      await tab.evaluate(`(() => { const b = document.querySelector('[role="dialog"] button[aria-label="بستن پیش‌نمایش"]'); b && b.click(); return 1 })()`);
      await sleep(200);
    }

    const parity = [];
    const parityCases = ONLY === "layout" ? [] : PARITY_CASES;
    for (const testCase of parityCases) {
      const label = `${testCase.pack}/${testCase.stops}/${testCase.capacity}`;
      const previewPages = await openQuote(tab, settingsFor(testCase.pack, testCase.stops, testCase.capacity));
      const pdfPath = await exportPdf(tab);
      const diffs = await comparePdf(tab, pdfPath);
      const clone = await tab.evaluate(CLONE_CHECK);
      const worst = Math.max(...diffs.map((diff) => diff.difference));
      const cloneMismatch = clone.flatMap((page) => page.rows.filter((row) => row.clone === null || Math.abs(row.clone - row.live) > 0.5).map((row) => `p${page.page} ${row.id}: ${row.live} vs ${row.clone}`));
      parity.push({
        case: label,
        previewPages,
        pdfPages: diffs[0]?.pdfPages ?? 0,
        pixelDiff: diffs.map((diff) => (diff.difference * 100).toFixed(3) + "%").join(", "),
        shiftedDiff: diffs.map((diff) => (diff.shifted * 100).toFixed(2) + "%").join(", "),
        control: diffs[0].control === undefined ? "-" : (diffs[0].control * 100).toFixed(1) + "%",
        rowMismatch: cloneMismatch.length,
      });
      if (previewPages !== (diffs[0]?.pdfPages ?? -1))
        problems.push(`${label}: preview has ${previewPages} pages, the PDF has ${diffs[0]?.pdfPages}`);
      if (worst > PIXEL_LIMIT) problems.push(`${label}: ${(worst * 100).toFixed(3)}% of the sheet differs from the PDF`);
      if (diffs[0].control !== undefined && diffs[0].control < 0.01)
        problems.push(`${label}: the comparison cannot tell two different sheets apart (control ${(diffs[0].control * 100).toFixed(2)}%)`);
      if (cloneMismatch.length) problems.push(`${label}: exported markup changes ${cloneMismatch.length} row heights (${cloneMismatch.slice(0, 3).join("; ")})`);
      await tab.evaluate(`(() => { const b = document.querySelector('[role="dialog"] button[aria-label="بستن پیش‌نمایش"]'); b && b.click(); return 1 })()`);
      await sleep(200);
    }

    console.log("\nLayout cases (rows one line, packed, startup ≤ 2 sheets)");
    console.table(summary);
    if (firstFields) {
      console.log(`\nInfo block (${firstFields.case}), design: right 460..749, left 45..449, label 126, row 36.5, gap 17`);
      console.table(firstFields.fields);
    }

    console.log("\nPreview vs PDF");
    console.table(parity);

    if (problems.length) {
      console.error(`\n${problems.length} problem(s):`);
      for (const problem of problems.slice(0, 40)) console.error(" - " + problem);
      process.exitCode = 1;
    } else {
      console.log("\nAll print layout checks passed.");
    }
  } finally {
    tab.close();
    child.kill();
    // The browser keeps its profile locked for a moment; a temp folder that stays
    // behind is harmless, a failed run is not.
    await sleep(700);
    try {
      fs.rmSync(TEMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      /* Windows file locks: the folder is in the system temp directory anyway */
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

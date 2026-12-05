import { isDesktopApp } from "./persistence";

/**
 * Printer-independent PDF export.
 *
 * `window.print()` depends on the machine: WebView2 print policies, a missing "Microsoft Print to PDF",
 * a blocked print dialog... none of which the app can detect. This module instead draws the quote itself
 * (DOM -> SVG foreignObject -> canvas -> JPEG) and writes a real multi-page A4 PDF with no dependency,
 * so the result is identical on every computer, offline.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const XHTML_NS = "http://www.w3.org/1999/xhtml";

/** A4 at 96 dpi (CSS px). The document is placed inside 12 mm margins, like the printed page. */
const PAGE_WIDTH_PX = 794;
const PAGE_HEIGHT_PX = 1123;
const MARGIN_PX = 45;
const PX_TO_PT = 0.75;
const MAX_CANVAS_SIDE = 16000;

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("FileReader failed"));
    reader.readAsDataURL(blob);
  });
}

async function urlToDataUrl(url: string): Promise<string> {
  if (url.startsWith("data:")) return url;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Cannot load ${url}`);
  return blobToDataUrl(await response.blob());
}

/** Every @font-face of the page, with its files embedded, so the PDF uses the same Peyda font as the screen. */
async function collectFontFaceCss(): Promise<string> {
  const rules: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let cssRules: CSSRuleList;
    try {
      cssRules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(cssRules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const base = sheet.href ?? document.baseURI;
      let css = rule.cssText;
      const urls = Array.from(css.matchAll(/url\((["']?)(.*?)\1\)/g));
      for (const match of urls) {
        const raw = match[2];
        if (raw.startsWith("data:")) continue;
        try {
          const absolute = new URL(raw, base).href;
          css = css.split(match[0]).join(`url("${await urlToDataUrl(absolute)}")`);
        } catch {
          /* a font file that cannot be read: the browser falls back to the next source / Tahoma */
        }
      }
      rules.push(css);
    }
  }
  return rules.join("\n");
}

/** Copies the computed style of every element so the clone renders the same without any stylesheet. */
function inlineComputedStyles(source: Element, target: Element): void {
  if (source instanceof HTMLElement || source instanceof SVGElement) {
    const computed = getComputedStyle(source);
    let css = "";
    for (let index = 0; index < computed.length; index += 1) {
      const name = computed[index];
      css += `${name}:${computed.getPropertyValue(name)};`;
    }
    target.setAttribute("style", css);
  }
  for (let index = 0; index < source.children.length; index += 1) {
    inlineComputedStyles(source.children[index], target.children[index]);
  }
}

async function inlineImages(root: Element): Promise<void> {
  const images = Array.from(root.querySelectorAll("img"));
  await Promise.all(
    images.map(async (image) => {
      const source = image.getAttribute("src");
      if (!source) return;
      try {
        image.setAttribute("src", await urlToDataUrl(new URL(source, document.baseURI).href));
        image.removeAttribute("srcset");
        image.removeAttribute("loading");
      } catch {
        /* the logo is decorative: a missing file must not stop the export */
      }
    }),
  );
}

function loadSvgImage(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The quote could not be rendered"));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) return reject(new Error("JPEG encoding failed"));
        blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
      },
      "image/jpeg",
      0.93,
    );
  });
}

/**
 * Page breaks sit between table rows (and before the footer block), never through a row.
 * Offsets are CSS px from the top of the document.
 */
function computePageBreaks(root: HTMLElement, totalHeight: number, pageContentHeight: number): number[] {
  const top = root.getBoundingClientRect().top;
  const candidates: { at: number; keepWithNext: boolean }[] = [];
  root.querySelectorAll("tr").forEach((row) => {
    const rect = row.getBoundingClientRect();
    // Add the table's row spacing so the next page starts cleanly under the cut.
    const isSectionTitle = row.querySelector("th[colspan]") !== null;
    candidates.push({ at: rect.bottom - top + 3, keepWithNext: isSectionTitle });
  });
  const footer = root.querySelector("footer");
  if (footer) candidates.push({ at: footer.getBoundingClientRect().top - top, keepWithNext: false });

  const breaks: number[] = [];
  let start = 0;
  while (totalHeight - start > pageContentHeight + 1) {
    const limit = start + pageContentHeight;
    let best = -1;
    for (const candidate of candidates) {
      if (candidate.at > start + 80 && candidate.at <= limit && !candidate.keepWithNext) best = Math.max(best, candidate.at);
    }
    // A single block taller than a page cannot be split cleanly: cut it at the page edge.
    const at = best > 0 ? best : limit;
    breaks.push(at);
    start = at;
  }
  return breaks;
}

const encoder = new TextEncoder();

/** Minimal PDF writer: one full-width JPEG per A4 page. */
function buildPdf(pages: { jpeg: Uint8Array; widthPx: number; heightPx: number; imgW: number; imgH: number }[]): Uint8Array {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (data: Uint8Array | string) => {
    const bytes = typeof data === "string" ? encoder.encode(data) : data;
    chunks.push(bytes);
    length += bytes.length;
  };
  const startObject = (id: number) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
  };

  const pageWidthPt = 595.28;
  const pageHeightPt = 841.89;
  // Object ids: 1 catalog, 2 pages, then (page, content, image) per page.
  const pageIds = pages.map((_, index) => 3 + index * 3);

  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  startObject(1);
  push("<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  startObject(2);
  push(`<< /Type /Pages /Count ${pages.length} /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] >>\nendobj\n`);

  pages.forEach((page, index) => {
    const pageId = pageIds[index];
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const drawWidth = +(page.widthPx * PX_TO_PT).toFixed(2);
    const drawHeight = +(page.heightPx * PX_TO_PT).toFixed(2);
    const x = +((pageWidthPt - drawWidth) / 2).toFixed(2);
    const y = +(pageHeightPt - MARGIN_PX * PX_TO_PT - drawHeight).toFixed(2);
    const content = `q ${drawWidth} 0 0 ${drawHeight} ${x} ${y} cm /Im0 Do Q`;

    startObject(pageId);
    push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`);
    startObject(contentId);
    push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);
    startObject(imageId);
    push(`<< /Type /XObject /Subtype /Image /Width ${page.imgW} /Height ${page.imgH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`);
    push(page.jpeg);
    push("\nendstream\nendobj\n");
  });

  const objectCount = 2 + pages.length * 3;
  const xrefStart = length;
  let xref = `xref\n0 ${objectCount + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= objectCount; id += 1) xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  push(`${xref}trailer\n<< /Size ${objectCount + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  const output = new Uint8Array(length);
  let position = 0;
  for (const chunk of chunks) {
    output.set(chunk, position);
    position += chunk.length;
  }
  return output;
}

/** Renders the on-screen quote element into a PDF (A4, as many pages as needed). */
export async function renderElementToPdf(element: HTMLElement): Promise<Uint8Array> {
  if (document.fonts?.ready) await document.fonts.ready;

  const width = Math.ceil(element.getBoundingClientRect().width);

  const clone = element.cloneNode(true) as HTMLElement;
  inlineComputedStyles(element, clone);
  // The clone is positioned by the wrapper below, never by the on-screen layout.
  clone.style.margin = "0";
  clone.style.width = `${width}px`;
  clone.style.display = "block";
  await inlineImages(clone);

  // Measure the clone itself (what the image will show): inlined styles can differ from the live layout by a few px.
  const holder = document.createElement("div");
  holder.setAttribute("aria-hidden", "true");
  holder.style.cssText = `position:absolute;left:-100000px;top:0;width:${width}px;visibility:hidden;pointer-events:none;`;
  holder.appendChild(clone);
  document.body.appendChild(holder);
  const height = Math.ceil(clone.getBoundingClientRect().height);
  const pageContentHeight = PAGE_HEIGHT_PX - MARGIN_PX * 2;
  const breaks = computePageBreaks(clone, height, pageContentHeight);
  holder.remove();

  const wrapper = document.createElementNS(XHTML_NS, "div");
  wrapper.setAttribute("style", `width:${width}px;background:#ffffff;`);
  wrapper.appendChild(clone);
  const markup = new XMLSerializer().serializeToString(wrapper);
  const fontCss = await collectFontFaceCss();

  const svg =
    `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<style><![CDATA[${fontCss.replace(/]]>/g, "")}]]></style>` +
    `<foreignObject x="0" y="0" width="100%" height="100%">${markup}</foreignObject></svg>`;

  // Fonts embedded in an SVG image are fetched lazily: render once to warm them up, then draw for real.
  await loadSvgImage(svg);
  const image = await loadSvgImage(svg);

  const scale = Math.min(2.5, MAX_CANVAS_SIDE / height, MAX_CANVAS_SIDE / width);
  const full = document.createElement("canvas");
  full.width = Math.round(width * scale);
  full.height = Math.round(height * scale);
  const context = full.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, full.width, full.height);
  context.drawImage(image, 0, 0, full.width, full.height);

  const cuts = [0, ...breaks, height];
  const pages: Parameters<typeof buildPdf>[0] = [];
  for (let index = 0; index < cuts.length - 1; index += 1) {
    const sliceTop = Math.round(cuts[index] * scale);
    const sliceHeight = Math.max(1, Math.min(full.height - sliceTop, Math.round((cuts[index + 1] - cuts[index]) * scale)));
    const slice = document.createElement("canvas");
    slice.width = full.width;
    slice.height = sliceHeight;
    const sliceContext = slice.getContext("2d");
    if (!sliceContext) throw new Error("Canvas is not available");
    sliceContext.fillStyle = "#ffffff";
    sliceContext.fillRect(0, 0, slice.width, slice.height);
    sliceContext.drawImage(full, 0, sliceTop, full.width, sliceHeight, 0, 0, full.width, sliceHeight);
    pages.push({
      jpeg: await canvasToJpeg(slice),
      widthPx: width,
      heightPx: sliceHeight / scale,
      imgW: slice.width,
      imgH: slice.height,
    });
  }
  return buildPdf(pages);
}

function timestamp(): string {
  const now = new Date();
  const part = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}${part(now.getMonth() + 1)}${part(now.getDate())}-${part(now.getHours())}${part(now.getMinutes())}${part(now.getSeconds())}`;
}

/**
 * Saves the PDF and shows it. Desktop app: the native side writes the file (Desktop first,
 * falling back to Documents / Downloads / app data) and opens it. Browser: a normal download.
 * Returns where the file was saved (empty for a browser download).
 */
export async function savePdf(bytes: Uint8Array, quoteNumber: string): Promise<string> {
  const safeNumber = quoteNumber.replace(/[^A-Za-z0-9_-]/g, "");
  const fileName = `Bollourian-quote${safeNumber ? `-${safeNumber}` : ""}-${timestamp()}.pdf`;
  if (isDesktopApp()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string>("save_pdf", bytes, { headers: { "x-file-name": fileName } });
  }
  const copy = new Uint8Array(bytes);
  const url = URL.createObjectURL(new Blob([copy], { type: "application/pdf" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  return "";
}

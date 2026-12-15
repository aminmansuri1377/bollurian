import {
  QUOTE_PAGE_HEIGHT,
  QUOTE_PAGE_WIDTH,
} from "./print-layout";
import { isDesktopApp } from "./persistence";

/**
 * Printer-independent PDF export.
 *
 * `window.print()` depends on the machine: WebView2 print policies, a missing "Microsoft Print to PDF",
 * a blocked print dialog... none of which the app can detect. This module instead draws each A4 sheet
 * of the quote itself (DOM -> SVG foreignObject -> canvas -> JPEG) and writes a real multi-page A4 PDF
 * with no dependency, so the result is identical on every computer, offline.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const XHTML_NS = "http://www.w3.org/1999/xhtml";

/** A4 in PDF points, and the 96 dpi CSS px size of each rendered sheet. */
const PAGE_WIDTH_PT = 595.28;
const PAGE_HEIGHT_PT = 841.89;
const MAX_CANVAS_SIDE = 16000;
const MAX_SCALE = 2.5;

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

/**
 * Properties that decide where a line may break. The clone is laid out inside an SVG
 * image, where text can measure a hair wider than on screen; a copied `break-word`
 * would then split a name over two lines inside a box that already fits it exactly.
 * `text-wrap-mode` is NOT skipped: it is the longhand of `white-space: nowrap`, and the
 * SVG image has no stylesheet, so without it a name wraps and its last word is lost.
 */
const BREAK_PROPERTIES = new Set([
  "overflow-wrap",
  "word-break",
  "word-wrap",
  "hyphens",
  "line-break",
  "text-wrap",
  "text-wrap-style",
]);

/**
 * Makes single-line text unbreakable and unclipped in the clone. Sizes copied from the
 * live page are frozen to the pixel; if the SVG image measures a name a hair wider, a
 * frozen width would wrap its last word and a frozen height with `overflow: hidden`
 * would then hide it. Nowrap, automatic size and visible overflow make that impossible.
 */
function enforceSingleLine(root: HTMLElement): void {
  root
    .querySelectorAll<HTMLElement>(".whitespace-nowrap, [data-quote-fit], [data-quote-fit-text]")
    .forEach((node) => {
      node.style.setProperty("white-space", "nowrap");
      node.style.setProperty("text-wrap-mode", "nowrap");
    });
  root.querySelectorAll<HTMLElement>("[data-quote-fit]").forEach((box) => {
    box.style.setProperty("overflow", "visible");
    box.style.setProperty("height", "auto");
    box.style.setProperty("block-size", "auto");
  });
  root.querySelectorAll<HTMLElement>("[data-quote-fit-text]").forEach((text) => {
    text.style.setProperty("width", "auto");
    text.style.setProperty("inline-size", "auto");
    text.style.setProperty("height", "auto");
    text.style.setProperty("block-size", "auto");
  });
}

/** Copies the computed style of every element so the clone renders the same without any stylesheet. */
function inlineComputedStyles(source: Element, target: Element): void {
  if (source instanceof HTMLElement || source instanceof SVGElement) {
    const computed = getComputedStyle(source);
    let css = "";
    for (let index = 0; index < computed.length; index += 1) {
      const name = computed[index];
      if (BREAK_PROPERTIES.has(name)) continue;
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

interface RasterPage {
  jpeg: Uint8Array;
  width: number;
  height: number;
}

/** One A4 sheet element -> one JPEG covering the whole sheet. */
async function rasterizePage(element: HTMLElement, fontCss: string): Promise<RasterPage> {
  const clone = element.cloneNode(true) as HTMLElement;
  inlineComputedStyles(element, clone);
  enforceSingleLine(clone);
  // The clone is laid out by the wrapper below, never by the on-screen page.
  clone.style.margin = "0";
  clone.style.width = `${QUOTE_PAGE_WIDTH}px`;
  clone.style.height = `${QUOTE_PAGE_HEIGHT}px`;
  clone.style.boxShadow = "none";
  clone.style.display = "block";
  await inlineImages(clone);

  const wrapper = document.createElementNS(XHTML_NS, "div");
  wrapper.setAttribute(
    "style",
    `width:${QUOTE_PAGE_WIDTH}px;height:${QUOTE_PAGE_HEIGHT}px;background:#ffffff;overflow:hidden;`,
  );
  wrapper.appendChild(clone);
  const markup = new XMLSerializer().serializeToString(wrapper);

  const svg =
    `<svg xmlns="${SVG_NS}" width="${QUOTE_PAGE_WIDTH}" height="${QUOTE_PAGE_HEIGHT}" viewBox="0 0 ${QUOTE_PAGE_WIDTH} ${QUOTE_PAGE_HEIGHT}">` +
    `<style><![CDATA[${fontCss.replace(/]]>/g, "")}]]></style>` +
    `<foreignObject x="0" y="0" width="100%" height="100%">${markup}</foreignObject></svg>`;

  // Fonts embedded in an SVG image are fetched lazily: render once to warm them up, then draw for real.
  // The warm-up gets its own URL, otherwise the browser shows the cached first image
  // whose line breaks were computed before the font was ready.
  await loadSvgImage(`${svg}<!--warm-up-->`);
  const image = await loadSvgImage(svg);

  const scale = Math.min(MAX_SCALE, MAX_CANVAS_SIDE / QUOTE_PAGE_HEIGHT, MAX_CANVAS_SIDE / QUOTE_PAGE_WIDTH);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(QUOTE_PAGE_WIDTH * scale);
  canvas.height = Math.round(QUOTE_PAGE_HEIGHT * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  return { jpeg: await canvasToJpeg(canvas), width: canvas.width, height: canvas.height };
}

const encoder = new TextEncoder();

/** Minimal PDF writer: one full A4 JPEG per page. */
function buildPdf(pages: RasterPage[]): Uint8Array {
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
    // Each sheet already contains its own margins, so it covers the whole MediaBox.
    const content = `q ${PAGE_WIDTH_PT} 0 0 ${PAGE_HEIGHT_PT} 0 0 cm /Im0 Do Q`;

    startObject(pageId);
    push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH_PT} ${PAGE_HEIGHT_PT}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`);
    startObject(contentId);
    push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`);
    startObject(imageId);
    push(`<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`);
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

/**
 * Renders the A4 sheets of the preview into one PDF: as many pages as the document
 * has sheets, in the same order and with the same breaks the user sees.
 */
export async function renderPagesToPdf(pages: HTMLElement[]): Promise<Uint8Array> {
  if (!pages.length) throw new Error("The quote has no pages to export");
  if (document.fonts?.ready) await document.fonts.ready;

  const fontCss = await collectFontFaceCss();
  const rendered: RasterPage[] = [];
  for (const page of pages) {
    rendered.push(await rasterizePage(page, fontCss));
  }
  return buildPdf(rendered);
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

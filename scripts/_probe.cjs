const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 9336;
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), "probe-"));
const DOWNLOADS = path.join(TEMP, "downloads");
fs.mkdirSync(DOWNLOADS, { recursive: true });

function pdfJpegs(file) {
  const bytes = fs.readFileSync(file);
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
    if (data[0] === 0xff && data[1] === 0xd8) images.push(data.toString("base64"));
    index = end + 9;
  }
  return images;
}

async function main() {
  const args = process.argv.slice(2);
  const pack = args[0] || "full-semi";
  const stops = Number(args[1] || 10);
  const capacity = args[2] || "4-6";
  const motor = args[3] || "gearbox";
  const userFile = path.join(process.env.USERPROFILE, "Desktop", "Bollourian-quote-20261215-124633.pdf");
  const userPages = pdfJpegs(userFile);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "probe-profile-"));
  const child = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
    "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "--no-first-run", "--window-size=1200,1400", "about:blank",
  ], { stdio: "ignore" });
  for (let i = 0; i < 100; i += 1) { try { if ((await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok) break; } catch {} await sleep(200); }
  const info = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" })).json();
  const socket = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise((res, rej) => { socket.addEventListener("open", res, { once: true }); socket.addEventListener("error", rej, { once: true }); });
  let id = 0; const pending = new Map();
  socket.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (!m.id || !pending.has(m.id)) return; const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); });
  const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); socket.send(JSON.stringify({ id: n, method, params })); });
  const evaluate = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 1400, deviceScaleFactor: 1, mobile: false });
  const settings = { schemaVersion: 2, motor, stops, capacity, pack, railTypes: ["T5", "T9"], prices: {}, previousPrices: {}, quantities: {}, brands: {}, excluded: [], customer: "x", customerPhone: "1", quoteNumber: "1" };
  await send("Page.navigate", { url: "http://localhost:3123" });
  await sleep(2500);
  await evaluate(`localStorage.setItem("bollourian-state", ${JSON.stringify(JSON.stringify(settings))}); location.reload(); 1`);
  for (let i = 0; i < 80; i += 1) { await sleep(200); if (await evaluate(`Array.from(document.querySelectorAll("button")).some((b) => (b.textContent || "").trim() === "خروجی PDF" && !b.disabled)`)) break; }
  await evaluate(`Array.from(document.querySelectorAll("button")).find((b) => (b.textContent || "").trim() === "خروجی PDF").click(); 1`);
  for (let i = 0; i < 100; i += 1) { await sleep(200); if (await evaluate(`document.querySelectorAll('[role="dialog"] [data-quote-page]').length > 0`)) break; }
  await evaluate(`document.fonts.ready.then(() => true)`);
  await sleep(400);
  const rowsInfo = await evaluate(`(() => {
    const rows = Array.from(document.querySelectorAll('[role="dialog"] [data-quote-row]'));
    return rows.map((row) => { const fit = row.querySelector('[data-quote-fit]'); const line = row.querySelector('[data-quote-fit-text]'); return { name: (fit?.textContent || '').trim(), box: fit?.clientWidth, lineW: line ? Math.round(line.getBoundingClientRect().width * 10) / 10 : 0, font: fit ? getComputedStyle(fit).fontSize : '', weight: fit ? getComputedStyle(fit).fontWeight : '' }; }).filter((r) => /موتور|موتور یک|6.1|بهران 6|تک‌سرعته/.test(r.name) || (r.box && r.lineW > r.box * 0.95));
  })()`);
  console.log("rows:", JSON.stringify(rowsInfo, null, 1));
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: DOWNLOADS });
  await evaluate(`Array.from(document.querySelectorAll("button")).find((b) => (b.textContent || "").trim() === "ذخیره PDF").click(); 1`);
  let freshFile = null;
  for (let i = 0; i < 200; i += 1) {
    await sleep(200);
    const files = fs.readdirSync(DOWNLOADS).filter((f) => f.endsWith(".pdf"));
    if (files.length && fs.statSync(path.join(DOWNLOADS, files[0])).size > 1000) { freshFile = path.join(DOWNLOADS, files[0]); break; }
  }
  if (!freshFile) throw new Error("no pdf");
  const freshPages = pdfJpegs(freshFile);
  const compare = await evaluate(`(async () => {
    const load = (s) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = s; });
    const W = 794, H = 1123;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const gray = (img) => { canvas.width = W; canvas.height = H; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H); ctx.drawImage(img, 0, 0, W, H); const d = ctx.getImageData(0, 0, W, H).data; const g = new Uint8Array(W * H); for (let i = 0, p = 0; i < d.length; i += 4, p += 1) g[p] = Math.round((d[i] * 299 + d[i+1] * 587 + d[i+2] * 114) / 1000); return g; };
    const user = ${JSON.stringify(userPages)}.map((b) => load("data:image/jpeg;base64," + b));
    const fresh = ${JSON.stringify(freshPages)}.map((b) => load("data:image/jpeg;base64," + b));
    const out = [];
    for (let p = 0; p < Math.max(user.length, fresh.length); p += 1) {
      if (!user[p] || !fresh[p]) { out.push({ page: p + 1, missing: true }); continue; }
      const u = gray(await user[p]); const f = gray(await fresh[p]);
      let diff = 0; let minY = H, maxY = 0, minX = W, maxX = 0;
      for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
        const d = Math.abs(u[y * W + x] - f[y * W + x]);
        if (d > 60) { diff += 1; if (y < minY) minY = y; if (y > maxY) maxY = y; if (x < minX) minX = x; if (x > maxX) maxX = x; }
      }
      out.push({ page: p + 1, diffPct: (diff / (W * H) * 100).toFixed(3), box: diff ? [minX, minY, maxX, maxY] : null });
    }
    return out;
  })()`);
  console.log(`case ${pack}/${stops}/${capacity}/${motor} fresh pages ${freshPages.length}, user pages ${userPages.length}`);
  console.log(JSON.stringify(compare, null, 1));
  // Row-level diff: compare each user page row area and save crops of user pages where diff is largest.
  for (let p = 0; p < userPages.length; p += 1) fs.writeFileSync(path.join(process.env.TEMP, `user${p + 1}.jpg`), Buffer.from(userPages[p], "base64"));
  for (let p = 0; p < freshPages.length; p += 1) fs.writeFileSync(path.join(process.env.TEMP, `fresh${p + 1}.jpg`), Buffer.from(freshPages[p], "base64"));
  socket.close(); child.kill(); await sleep(500);
  try { fs.rmSync(TEMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
}
main().catch((e) => { console.error(e); process.exitCode = 1; });

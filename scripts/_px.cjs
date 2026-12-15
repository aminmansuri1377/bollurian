const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 9338;
async function main() {
  const user = fs.readFileSync(path.join(process.env.TEMP, "user2.jpg")).toString("base64");
  const fresh = fs.readFileSync(path.join(process.env.TEMP, "fresh2.jpg")).toString("base64");
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "px-"));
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
  const result = await evaluate(`(async () => {
    const load = (s) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = s; });
    const userImg = await load("data:image/jpeg;base64,${user}");
    const freshImg = await load("data:image/jpeg;base64,${fresh}");
    const W = 794, H = 1123;
    const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const dark = (img) => { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H); ctx.drawImage(img, 0, 0, W, H); const d = ctx.getImageData(0, 0, W, H).data; const out = new Uint8Array(W * H); for (let i = 0, p = 0; i < d.length; i += 4, p += 1) out[p] = (d[i] + d[i+1] + d[i+2]) / 3; return out; };
    const u = dark(userImg), f = dark(freshImg);
    const scan = (g) => {
      // find horizontal pill rows: scan y from 170 to 700, in x 470..705, count dark pixels per y; group runs.
      const rows = [];
      let inRow = false, top = 0;
      const counts = [];
      for (let y = 170; y < 700; y += 1) {
        let c = 0;
        for (let x = 470; x < 600; x += 1) if (g[y * W + x] < 120) c += 1;
        counts[y] = c;
      }
      return counts;
    };
    // Instead: for fixed y bands of each row (row top 260 + i*44ish?), find text bbox for each y where there are dark pixels in name cell.
    const bands = (g) => {
      // Row pills: detect via border color in x=600 column: border dark pixels at top/bottom
      const tops = [];
      let prev = false;
      for (let y = 170; y < 1000; y += 1) {
        const isDark = g[y * W + 600] < 150;
        if (isDark && !prev) tops.push(y);
        prev = isDark;
      }
      return tops;
    };
    const analyze = (g, label) => {
      const pillTops = bands(g);
      const rows = [];
      // pill top list includes header pill and title bar; take pills between y 250 and 1000 where height > 25 later
      const tops = [];
      let prev = false, start = 0;
      for (let y = 170; y < 1000; y += 1) {
        const isDark = g[y * W + 600] < 150;
        if (isDark && !prev) start = y;
        if (!isDark && prev && y - start > 20) tops.push([start, y]);
        prev = isDark;
      }
      for (let i = 0; i < tops.length; i += 1) {
        const [a, b] = tops[i];
        // find text bbox inside x 470..700 (excluding border pixels near a,b)
        let minX = W, maxX = 0, minY = H, maxY = 0;
        for (let y = a + 5; y < b - 5; y += 1) for (let x = 470; x < 700; x += 1) {
          if (g[y * W + x] < 120) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
        }
        rows.push({ pill: [a, b], textX: [minX, maxX], textY: [minY, maxY], w: maxX - minX, h: maxY - minY });
      }
      return rows;
    };
    return { user: analyze(u), fresh: analyze(f) };
  })()`);
  console.log("user", JSON.stringify(result.user.slice(0, 12)));
  console.log("fresh", JSON.stringify(result.fresh.slice(0, 12)));
  socket.close(); child.kill(); await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
}
main().catch((e) => { console.error(e); process.exitCode = 1; });

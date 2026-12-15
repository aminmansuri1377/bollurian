const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 9335;
async function main() {
  const names = JSON.parse(fs.readFileSync(path.join(process.env.TEMP, "allnames.json"), "utf8"));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "meas-"));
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
  await send("Page.navigate", { url: "http://localhost:3123" });
  await sleep(2500);
  await evaluate(`document.fonts.ready.then(() => true)`);
  const result = await evaluate(`(() => {
    const names = ${JSON.stringify(names)};
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:-10000px;top:0;font-family:var(--font-sans);font-size:12px;";
    document.body.appendChild(host);
    const measure = (weight) => names.map((name) => {
      const s = document.createElement("span");
      s.style.cssText = "display:inline-block;white-space:nowrap;font-weight:" + weight;
      s.textContent = name;
      host.appendChild(s);
      const w = s.getBoundingClientRect().width;
      host.removeChild(s);
      return { name, w: Math.round(w * 10) / 10 };
    });
    const regular = measure("400");
    const bold = measure("700");
    const fontFamily = getComputedStyle(host).fontFamily;
    host.remove();
    const top = (list) => [...list].sort((a, b) => b.w - a.w).slice(0, 10);
    return { fontFamily, regular: top(regular), bold: top(bold), over237: regular.filter((x) => x.w > 227).length, over237bold: bold.filter((x) => x.w > 227).length };
  })()`);
  console.log(JSON.stringify(result, null, 1));
  socket.close(); child.kill(); await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
}
main().catch((e) => { console.error(e); process.exitCode = 1; });

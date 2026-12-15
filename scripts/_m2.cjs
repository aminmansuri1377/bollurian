const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PORT = 9337;
async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "meas2-"));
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
    const names = ${JSON.stringify(JSON.parse(fs.readFileSync(path.join(process.env.TEMP, "allnames.json"), "utf8")))};
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:-10000px;top:0;font-size:12px;";
    document.body.appendChild(host);
    const measure = (family, weight) => {
      const out = {};
      for (const name of names) {
        const s = document.createElement("span");
        s.style.cssText = "display:inline-block;white-space:nowrap;font-family:" + family + ";font-weight:" + weight;
        s.textContent = name;
        host.appendChild(s);
        out[name] = Math.round(s.getBoundingClientRect().width * 10) / 10;
        host.removeChild(s);
      }
      return out;
    };
    const peyda = measure("var(--font-sans)", "400");
    const tahoma = measure("Tahoma", "400");
    const arial = measure("Arial", "400");
    host.remove();
    const top = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, 6);
    return { peyda: top(peyda), tahoma: top(tahoma), arial: top(arial), motor: { peyda: peyda["موتور 6.1 کیلووات تک‌سرعته بهران"], tahoma: tahoma["موتور 6.1 کیلووات تک‌سرعته بهران"] } };
  })()`);
  console.log(JSON.stringify(result, null, 1));
  socket.close(); child.kill(); await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
}
main().catch((e) => { console.error(e); process.exitCode = 1; });

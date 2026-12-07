// Preflight for `tauri dev`.
//
// Next.js keeps one dev server per project and records it in .next/dev/lock.
// If a previous run left that server alive (orphaned when its terminal closed),
// every new `next dev` aborts with "Another next dev server is already running",
// so nothing listens on the port the Tauri window loads and it shows
// ERR_CONNECTION_REFUSED. Stop that leftover server, then make sure the port
// the window uses is actually free.
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const host = process.env.DEV_HOST || "127.0.0.1";
const port = Number(process.env.DEV_PORT || 3000);
const lockPath = path.join(root, ".next", "dev", "lock");

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function readLock() {
  try {
    return JSON.parse(fs.readFileSync(lockPath, "utf8"));
  } catch {
    return null;
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

function isNodeProcess(pid) {
  const result = spawnSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], {
    encoding: "utf8",
  });
  return /node\.exe/i.test(result.stdout || "");
}

function stopProcessTree(pid) {
  spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { encoding: "utf8" });
}

// 1) Stop this project's own leftover dev server, if the lock points at a live one.
const lock = readLock();
let stoppedStaleServer = false;

if (lock && Number.isInteger(lock.pid)) {
  if (isAlive(lock.pid) && isNodeProcess(lock.pid)) {
    console.log(
      `Stopping leftover dev server of this project (PID ${lock.pid}, port ${lock.port ?? "unknown"}).`,
    );
    stopProcessTree(lock.pid);
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline && isAlive(lock.pid)) sleep(150);
    stoppedStaleServer = true;
  }

  if (!isAlive(lock.pid)) {
    try {
      fs.rmSync(lockPath, { force: true });
    } catch {
      // A lock that cannot be removed only costs a warning; Next checks liveness itself.
    }
  }
}

// 2) The port the Tauri window loads must be free, otherwise Next silently moves.
const server = net.createServer();

server.once("error", (error) => {
  if (error.code !== "EADDRINUSE") {
    console.error(`Cannot check port ${port}: ${error.message}`);
    process.exit(1);
  }

  console.error(
    [
      "",
      `پورت ${port} اشغال است. پنجرهٔ برنامه به همین پورت وصل می‌شود، بنابراین سرور dev روی پورت دیگری بالا می‌آید و برنامه خطای "localhost refused to connect" می‌دهد.`,
      "فرایند اشغال‌کننده را ببندید و دوباره اجرا کنید:",
      `  netstat -ano | grep :${port}`,
      "  taskkill //F //PID <شناسهٔ فرایند>",
      "",
    ].join("\n"),
  );
  process.exit(1);
});

server.once("listening", () => {
  server.close(() => {
    if (stoppedStaleServer) console.log(`Port ${port} is free, starting the dev server.`);
    process.exit(0);
  });
});

server.listen(port, host);

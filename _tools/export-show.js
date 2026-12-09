// 把"放映"导出成视频（mp4，竖屏 1080x1920，带《那些花儿》）。
//
// 原理：用无界面的 Chrome 打开 web/ 里的放映页，一帧一帧地"跳到第 t 秒"并截图，
// 再交给 ffmpeg 合成视频。因为放映每一帧都是时间 t 的纯函数，所以导出的视频和网页上看到的一模一样。
//
// 用法（在项目根目录）：
//   node _tools/export-show.js                      导出完整视频到 _export/给紫钦-放映.mp4
//   node _tools/export-show.js --shots 8,40,120     只截这几个时间点（秒）看看画面，不生成视频
//   node _tools/export-show.js --from 0 --to 30     只导出 0~30 秒，先试试效果
// 可选：--fps 24  --scale 2（2=1080x1920，1=540x960，更快）  --out 路径  --audio 路径  --no-audio
// 公司网络需要代理时，运行前设置 HTTPS_PROXY（Chrome 会读取它）。
const { spawn } = require("child_process")
const http = require("http")
const fs = require("fs")
const crypto = require("crypto")
const os = require("os")
const path = require("path")

const root = path.join(__dirname, "..")
const webDir = path.join(root, "web")
const args = process.argv.slice(2)
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`)
  if (i < 0) return def
  const v = args[i + 1]
  return v === undefined || v.startsWith("--") ? true : v
}
const FPS = Number(opt("fps", 24))
const CRF = String(opt("crf", 18)) // 数字越大文件越小、画质越低；给手机下载用 22~24 就够
const SCALE = Number(opt("scale", 2))
const FROM = Number(opt("from", 0))
const TO = opt("to", null)
const SHOTS = opt("shots", "")
const OUT = path.resolve(root, opt("out", path.join("_export", "给紫钦-放映.mp4")))
const AUDIO = opt("no-audio", false) ? "" : path.resolve(root, opt("audio", path.join("web", "bgm-flowers.mp3")))
const W = 540
const H = 960
const cacheDir = path.join(root, "_export", "cache")
// 组合编号：不填就随机一个，并打印出来；想复现同一种组合，用 --seed 编号
const SEED = Number(opt("seed", 0)) || (Math.floor(Math.random() * 4294967295) || 1)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".mp3": "audio/mpeg", ".png": "image/png", ".jpg": "image/jpeg", ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".pdf": "application/pdf"
}

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split("?")[0])
      const isCache = url.startsWith("/__cache/")
      const baseDir = isCache ? cacheDir : webDir
      const file = path.join(baseDir, isCache ? url.slice(9) : url === "/" ? "index.html" : url)
      if (!file.startsWith(baseDir) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404)
        return res.end("not found")
      }
      const size = fs.statSync(file).size
      const head = { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store", "Accept-Ranges": "bytes" }
      const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "")
      if (range) {
        // 视频需要支持"从中间读"，否则无法精确跳帧
        const a = range[1] ? Number(range[1]) : 0
        const b = range[2] ? Number(range[2]) : size - 1
        res.writeHead(206, Object.assign(head, { "Content-Range": `bytes ${a}-${b}/${size}`, "Content-Length": b - a + 1 }))
        return fs.createReadStream(file, { start: a, end: b }).pipe(res)
      }
      res.writeHead(200, Object.assign(head, { "Content-Length": size }))
      fs.createReadStream(file).pipe(res)
    })
    server.listen(0, "127.0.0.1", () => resolve(server))
  })
}

function findBrowser() {
  const list = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  ]
  return list.find((p) => fs.existsSync(p))
}

function ffmpegPath() {
  try {
    return require(path.join(__dirname, "node_modules", "ffmpeg-static"))
  } catch (e) {
    return "ffmpeg"
  }
}

function run(cmd, cmdArgs) {
  return new Promise((resolve) => {
    const p = spawn(cmd, cmdArgs, { stdio: ["ignore", "ignore", "pipe"] })
    let err = ""
    p.stderr.on("data", (d) => (err += d))
    p.on("close", (code) => resolve({ code, err }))
  })
}

// 下载文件。Node 自带的 fetch 不走系统代理，公司网络下会连不上，所以失败后在 Windows 上改用 PowerShell（会走系统代理）。
async function download(url, dest) {
  try {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 12000)
    const res = await fetch(url, { signal: ctl.signal })
    clearTimeout(timer)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()))
    return
  } catch (e) {
    if (process.platform !== "win32") throw new Error(`视频下载失败：${e.message}`)
  }
  const r = await run("powershell", ["-NoProfile", "-Command", `$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -UseBasicParsing -Uri '${url}' -OutFile '${dest}'`])
  if (r.code !== 0) throw new Error(`视频下载失败：${r.err.slice(0, 200)}`)
}

// 手机拍的视频常是 HEVC / HDR，电脑上的 Chrome 不一定解得开，颜色也会发灰。
// 导出前先把用到的几段视频转成通用的 H.264（HDR 转成普通色彩），缓存在 _export/cache，再让页面改用这些副本。
async function prepareVideos(ev) {
  const urls = await ev("window.__show.videos()")
  if (!urls || !urls.length) return
  fs.mkdirSync(cacheDir, { recursive: true })
  const ff = ffmpegPath()
  const map = {}
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i]
    const name = "v" + crypto.createHash("md5").update(url).digest("hex").slice(0, 10) + ".mp4"
    const out = path.join(cacheDir, name)
    if (!fs.existsSync(out)) {
      console.log(`  处理视频 ${i + 1}/${urls.length}…`)
      const raw = path.join(cacheDir, name + ".src")
      await download(url, raw)
      const probe = await run(ff, ["-hide_banner", "-i", raw])
      const hdr = /arib-std-b67|smpte2084|bt2020/.test(probe.err)
      const vf = "scale='min(1080,iw)':-2," + (hdr
        ? "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p"
        : "format=yuv420p")
      const r = await run(ff, ["-y", "-hide_banner", "-loglevel", "error", "-i", raw, "-t", "10", "-an", "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-g", "12", "-movflags", "+faststart", out])
      fs.rmSync(raw, { force: true })
      if (r.code !== 0) {
        console.error("  这段视频转码失败，会用封面照片代替：", r.err.split("\n").slice(-3).join(" "))
        continue
      }
    }
    map[url] = `/__cache/${name}`
  }
  await ev(`window.__show.mapVideos(${JSON.stringify(map)})`)
}

async function main() {
  const browser = findBrowser()
  if (!browser) throw new Error("没找到 Chrome 或 Edge，请先安装其中一个")
  const server = await serve()
  const base = `http://127.0.0.1:${server.address().port}`
  const port = 9400 + Math.floor(Math.random() * 400)
  const profile = path.join(os.tmpdir(), `show-export-${Date.now()}`)
  const flags = ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", "--mute-audio", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "about:blank"]
  if (opt("flags", false)) flags.splice(flags.length - 1, 0, ...String(opt("flags")).split(",").filter(Boolean).map((f) => "--" + f)) // 调试用：额外的浏览器参数，逗号分隔、不带 --
  if (process.env.HTTPS_PROXY) flags.unshift(`--proxy-server=${process.env.HTTPS_PROXY}`)
  const chrome = spawn(browser, flags, { stdio: "ignore" })
  const cleanup = () => {
    try { chrome.kill() } catch (e) {}
    try { server.close() } catch (e) {}
  }
  process.on("exit", cleanup)

  let wsUrl = ""
  for (let i = 0; i < 60 && !wsUrl; i++) {
    await sleep(500)
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
      const page = list.find((t) => t.type === "page")
      if (page) wsUrl = page.webSocketDebuggerUrl
    } catch (e) {}
  }
  if (!wsUrl) throw new Error("浏览器没有启动起来")
  const ws = new WebSocket(wsUrl)
  await new Promise((r) => (ws.onopen = r))
  let id = 0
  const pending = new Map()
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data)
    if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params.exceptionDetails
      console.error("[页面报错]", d.exception?.description || d.text)
    } else if (msg.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(msg.params.type)) {
      console.error(`[页面${msg.params.type}]`, msg.params.args.map((a) => a.value || a.description || "").join(" ").slice(0, 300))
    }
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg.error ? { error: msg.error } : msg.result || {})
      pending.delete(msg.id)
    }
  }
  const send = (method, params = {}) => new Promise((res) => {
    const i = ++id
    pending.set(i, res)
    ws.send(JSON.stringify({ id: i, method, params }))
  })
  const ev = async (expression) => {
    const r = await send("Runtime.evaluate", { returnByValue: true, awaitPromise: true, userGesture: true, expression })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result ? r.result.value : undefined
  }

  await send("Page.enable")
  await send("Runtime.enable")
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: SCALE, mobile: false })
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `sessionStorage.setItem("om_ok","hzq");sessionStorage.setItem("om_key","hzq");sessionStorage.setItem("om_bgm","off");sessionStorage.setItem("om_show_seen","1")`
  })
  console.log("正在打开页面，读取云端内容…")
  console.log(`组合编号：${SEED}（之后加 --seed ${SEED} 可以重新得到同一部）`)
  if (opt("web", false)) {
    // 调试用：按网页上真实的方式播放（不是导出），隔几秒执行 --eval 的表达式并打印
    if (opt("throttle", false)) await send("Emulation.setCPUThrottlingRate", { rate: Number(opt("throttle", 4)) }) // 调试用：模拟较慢的手机
    await send("Page.navigate", { url: opt("gate", false) ? `${base}/` : `${base}/?show=1&seed=${SEED}` })
    for (let i = 0; i < Number(opt("rounds", 4)); i++) {
      await sleep(Number(opt("every", 4000)))
      console.log(JSON.stringify(await ev(String(opt("eval", "document.title"))).catch((e) => "ERR " + e.message)))
    }
    cleanup()
    return
  }
  await send("Page.navigate", { url: `${base}/?export=1&dpr=${SCALE}&seed=${SEED}` })
  let ready = false
  for (let i = 0; i < 240 && !ready; i++) {
    await sleep(500)
    ready = await ev("!!window.__showReady").catch(() => false)
  }
  if (!ready) throw new Error("页面没有准备好（可能读不到云端数据，检查网络或代理）")
  const duration = await ev("window.__show.duration")
  const FP = await ev("window.__show.fp")
  console.log(`放映总长 ${duration.toFixed(1)} 秒，组合编号 ${SEED}，指纹 ${FP}`)

  if (opt("eval", false)) {
    // 调试用：在页面里执行一段表达式并打印结果
    console.log(JSON.stringify(await ev(String(opt("eval", ""))), null, 1))
    cleanup()
    return
  }

  if (opt("list", false)) {
    // 用线上真实数据，把整部片子每一幕列出来，方便逐条检查（同一个 --seed 就是同一种组合）
    const rows = await ev(`window.__show.timeline.scenes.map((s) => ({
      start: s.start, dur: s.dur, kind: s.kind, warn: !!s.warn,
      text: s.kind === "overlay" ? "[" + (s.bgs || []).length + "张底图] " + s.lines.map((l) => l.text || "—").join(" / ")
        : s.kind === "photo" || s.kind === "video" ? (s.kicker ? "〔" + s.kicker + "〕" : "") + (s.title || "(无标题)") + " ｜ " + (s.quote || "")
        : s.kind === "pol" || s.kind === "grid" ? (s.kicker ? "〔" + s.kicker + "〕" : "") + "[" + s.imgs.length + "张] " + (s.title || "(无标题)") + " ｜ " + (s.quote || "")
        : s.kind === "date" ? s.kicker + " " + s.title + " " + s.headWord + " " + s.to + s.label + " ｜ " + s.sub
        : s.kind === "paper" ? "信笺 " + s.date + " ｜ " + s.hello + " " + s.sents.join(" ") + " —— " + s.sign
        : s.kind === "wall" ? "信的全集：" + s.count + "封，摆出" + s.cards.length + "封 ｜ " + s.cards.map((c) => c.date + (c.text ? " " + c.text : "")).join(" / ")
        : s.kind === "sky" ? "星河：" + s.total + "个字，" + s.lines.length + "句 ｜ " + s.lines.join(" / ")
        : s.kind === "catalog" ? "全集：" + s.count + "个故事，飘出" + s.titles.length + "个名字 ｜ " + s.sub.join(" / ")
        : s.kind === "stats" ? s.rows.map((r) => r.to + r.label).join(" / ")
        : s.line || ""
    }))`)
    const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`
    rows.forEach((r) => console.log(`[${fmt(r.start)}] ${r.kind.padEnd(6)} ${r.dur.toFixed(1).padStart(4)}s  ${r.text}${r.warn ? "   ⚠ 原话里没挑到合适的句子，已换成概括句" : ""}`))
    console.log(`\n总长 ${fmt(duration)}（${duration.toFixed(1)} 秒），共 ${rows.length} 幕`)
    cleanup()
    return
  }

  await prepareVideos(ev)

  const shoot = async (t, format = "jpeg") => {
    await ev(`window.__show.seek(${t})`)
    const r = await send("Page.captureScreenshot", { format, quality: 92, captureBeyondViewport: false })
    if (!r.data) throw new Error("截图失败：" + JSON.stringify(r.error || r))
    return Buffer.from(r.data, "base64")
  }

  if (SHOTS) {
    const dir = path.join(root, "_export", "show-shots")
    fs.mkdirSync(dir, { recursive: true })
    for (const raw of String(SHOTS).split(",")) {
      const t = Number(raw)
      const buf = await shoot(t, "png")
      const file = path.join(dir, `t${String(Math.round(t * 10)).padStart(5, "0")}.png`)
      fs.writeFileSync(file, buf)
      console.log(`第 ${t} 秒 → ${file}`)
    }
    cleanup()
    return
  }

  const end = Math.min(duration, TO === null ? duration : Number(TO))
  const total = Math.round((end - FROM) * FPS)
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  const ffArgs = ["-y", "-hide_banner", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-"]
  if (AUDIO) ffArgs.push("-ss", String(FROM), "-i", AUDIO)
  ffArgs.push("-map", "0:v")
  if (AUDIO) {
    const len = end - FROM
    ffArgs.push("-map", "1:a", "-af", `afade=t=in:st=0:d=2.5,afade=t=out:st=${Math.max(0, len - 5).toFixed(2)}:d=5`, "-c:a", "aac", "-b:a", "192k")
  }
  ffArgs.push("-c:v", "libx264", "-preset", "medium", "-crf", CRF, "-pix_fmt", "yuv420p", "-r", String(FPS), "-t", (end - FROM).toFixed(3), "-movflags", "+faststart", OUT)
  const ff = spawn(ffmpegPath(), ffArgs, { stdio: ["pipe", "inherit", "inherit"] })
  const ffDone = new Promise((resolve, reject) => {
    ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg 退出码 ${code}`))))
    ff.stdin.on("error", () => {})
  })

  console.log(`开始导出 ${FROM}s ~ ${end.toFixed(1)}s，共 ${total} 帧（${FPS} 帧/秒，${W * SCALE}x${H * SCALE}）…`)
  const t0 = Date.now()
  for (let i = 0; i < total; i++) {
    const t = FROM + i / FPS
    let buf
    for (let tries = 0; tries < 3 && !buf; tries++) {
      try { buf = await shoot(t) } catch (e) { if (tries === 2) throw e; await sleep(300) }
    }
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r))
    if (i % 48 === 0 || i === total - 1) {
      const done = i + 1
      const eta = ((Date.now() - t0) / done) * (total - done) / 1000
      process.stdout.write(`\r  ${done}/${total} 帧  ${(done / total * 100).toFixed(0)}%  剩余约 ${Math.ceil(eta / 60)} 分钟   `)
    }
  }
  ff.stdin.end()
  await ffDone
  // 旁边留一个说明文件：编号、指纹、大小。发布到云端时靠它把"视频"和"网页上的同一种组合"对上
  fs.writeFileSync(OUT + ".json", JSON.stringify({ seed: SEED, fp: FP, duration, mb: Math.round(fs.statSync(OUT).size / 1048576), scale: SCALE, crf: CRF, at: new Date().toISOString() }, null, 1))
  console.log(`\n完成：${OUT}`)
  cleanup()
}

main().then(() => process.exit(0)).catch((e) => {
  console.error("\n导出失败：" + (e.message || e))
  process.exit(1)
})

// 给已经上传的视频各做一段"放映专用的小视频"，传回云端，放映时优先播它。
//
// 为什么要做：手机拍的原视频常常十几兆、1080p、HEVC/HDR，网页里边下边播会卡，
// 有的电脑还解不动。放映只需要几秒的静音画面，所以这里把每个视频截成最多 10 秒、
// 720p、H.264 的小文件（通常 1~3 兆），放映时播它，原视频一点也不动。
//
// 用法：
//   node _tools/make-clips.js                只看有哪些视频还没做，不改任何东西
//   node _tools/make-clips.js --apply        生成并上传，并更新记录（记录先备份）
//   node _tools/make-clips.js --apply --limit 2   只处理前 2 条记录（先试一下）
// 公司网络需要代理时，运行前设置 HTTPS_PROXY，并设置 NODE_USE_ENV_PROXY=1。
const fs = require("fs")
const os = require("os")
const path = require("path")
const { spawn, spawnSync } = require("child_process")

const FN = "https://ziqinghuiyilu-d0gzmlqwm75797fd9.service.tcloudbase.com/api/moments"
const KEY = "heziqing"
const CLIP_NAME = "__clip"
const SECONDS = 10
const SHORT_EDGE = 720
const ffmpeg = path.join(__dirname, "node_modules", "ffmpeg-static", "ffmpeg.exe")

const args = process.argv.slice(2)
const apply = args.includes("--apply")
const limitAt = args.indexOf("--limit")
const limit = limitAt > -1 ? Number(args[limitAt + 1]) : Infinity

async function call(action, payload) {
  const res = await fetch(FN, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Moments-Key": KEY },
    body: JSON.stringify({ action, key: KEY, ...payload })
  })
  const text = await res.text()
  let data = {}
  try {
    data = text ? JSON.parse(text) : {}
  } catch (error) {
    data = { error: text }
  }
  if (data.result && typeof data.result === "object") data = data.result
  if (!res.ok || data.ok === false) throw new Error(data.error || `云端请求失败 ${res.status}`)
  return data
}

function run(cmd, cmdArgs) {
  return new Promise((resolve) => {
    const p = spawn(cmd, cmdArgs, { stdio: ["ignore", "ignore", "pipe"] })
    let err = ""
    p.stderr.on("data", (d) => (err += d))
    p.on("close", (code) => resolve({ code, err }))
  })
}

// Node 自带的 fetch 不一定走系统代理，失败后在 Windows 上改用 PowerShell。
async function download(url, dest) {
  try {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 15000)
    const res = await fetch(url, { signal: ctl.signal })
    clearTimeout(timer)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()))
    return
  } catch (e) {
    if (process.platform !== "win32") throw new Error(`下载失败：${e.message}`)
  }
  // 公司代理需要用当前登录账号认证，所以带上 -ProxyUseDefaultCredentials
  const proxy = process.env.HTTPS_PROXY ? `-Proxy '${process.env.HTTPS_PROXY}' -ProxyUseDefaultCredentials` : ""
  const r = await run("powershell", ["-NoProfile", "-Command", `$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -UseBasicParsing ${proxy} -Uri '${url}' -OutFile '${dest}'`])
  if (r.code !== 0) throw new Error(`下载失败：${r.err.slice(0, 200)}`)
}

async function makeClip(input, output) {
  const probe = await run(ffmpeg, ["-hide_banner", "-i", input])
  const hdr = /arib-std-b67|smpte2084|bt2020/.test(probe.err)
  // 短边缩到 720，且保证是偶数；HDR 的转成普通色彩，不然颜色会发灰
  const scale = `scale=w='if(gt(iw,ih),-2,min(${SHORT_EDGE},iw))':h='if(gt(iw,ih),min(${SHORT_EDGE},ih),-2)'`
  const vf = scale + "," + (hdr
    ? "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p"
    : "format=yuv420p")
  const r = await run(ffmpeg, [
    "-y", "-hide_banner", "-loglevel", "error", "-i", input, "-t", String(SECONDS), "-an", "-vf", vf,
    "-r", "30", "-c:v", "libx264", "-profile:v", "main", "-level", "4.0", "-preset", "slow", "-crf", "25",
    "-maxrate", "3M", "-bufsize", "6M", "-g", "30", "-movflags", "+faststart", output
  ])
  if (r.code !== 0 || !fs.existsSync(output) || fs.statSync(output).size < 1000) {
    throw new Error((r.err || "ffmpeg 失败").split("\n").slice(-3).join(" "))
  }
}

async function upload(buffer, id) {
  const prepared = await call("prepareUpload", { file: { id, name: `${CLIP_NAME}.mp4`, mime: "video/mp4" } })
  const up = prepared.upload || {}
  if (!up.uploadUrl) throw new Error("没有拿到直传地址")
  const headers = { "Content-Type": "video/mp4" }
  if (up.authorization) headers.Authorization = up.authorization
  if (up.token) headers["x-cos-security-token"] = up.token
  if (up.cosFileId) headers["x-cos-meta-fileid"] = up.cosFileId
  const res = await fetch(up.uploadUrl, { method: "PUT", headers, body: buffer })
  if (!res.ok) throw new Error(`直传失败 ${res.status}`)
  return { fileID: up.fileID, url: up.url || "" }
}

;(async () => {
  const listed = await call("list")
  const entries = listed.entries || []
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const backupDir = path.join(__dirname, "backup")
  fs.mkdirSync(backupDir, { recursive: true })
  const backup = path.join(backupDir, `moments-clips-${stamp}.json`)
  fs.writeFileSync(backup, JSON.stringify(entries, null, 1))
  console.log(`共 ${entries.length} 条记录，已先备份（只含文字和文件地址）：${backup}`)

  const todo = []
  for (const entry of entries) {
    const files = entry.files || []
    const have = new Set(files.filter((f) => f.name === CLIP_NAME).map((f) => String(f.id).replace(/_c$/, "")))
    const need = files.filter((f) => f.name !== CLIP_NAME && /^video\//.test(f.mime || "") && !have.has(f.id))
    if (need.length) todo.push({ entry, need })
  }
  const total = todo.reduce((n, item) => n + item.need.length, 0)
  console.log(`需要做小视频：${todo.length} 条记录，${total} 个视频`)
  if (!apply) {
    console.log("这次只是预览，确认后加 --apply 再运行。")
    return
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "clips-"))
  let done = 0
  let failed = 0
  let saved = 0
  for (const { entry, need } of todo.slice(0, limit)) {
    const added = []
    for (const file of need) {
      const input = path.join(tmp, `in-${file.id}.mp4`)
      const output = path.join(tmp, `out-${file.id}.mp4`)
      try {
        await download(file.url, input)
        await makeClip(input, output)
        const buf = fs.readFileSync(output)
        const up = await upload(buf, `${file.id}_c`)
        added.push({ id: `${file.id}_c`, name: CLIP_NAME, mime: "video/mp4", fileID: up.fileID, url: up.url })
        done += 1
        console.log(`  ✓ ${file.id} ${(fs.statSync(input).size / 1048576).toFixed(1)}MB → ${(buf.length / 1048576).toFixed(2)}MB`)
      } catch (error) {
        failed += 1
        console.log(`  ✗ ${file.id}：${error.message}`)
      } finally {
        for (const p of [input, output]) {
          try {
            fs.unlinkSync(p)
          } catch (error) {
            // ignore
          }
        }
      }
    }
    if (!added.length) continue
    await call("save", {
      entry: {
        id: entry.id,
        objectId: entry.objectId,
        type: entry.type,
        title: entry.title,
        body: entry.body,
        happenedAt: entry.happenedAt,
        createdAt: entry.createdAt,
        demo: !!entry.demo,
        files: (entry.files || []).concat(added)
      }
    })
    saved += 1
    console.log(`已更新记录 ${entry.id}，新增 ${added.length} 个小视频`)
  }
  fs.rmSync(tmp, { recursive: true, force: true })
  console.log(`完成：小视频 ${done} 个，失败 ${failed} 个，更新记录 ${saved} 条`)
})().catch((error) => {
  console.error("出错：", error.message)
  process.exit(1)
})

// 把 _export/pool/ 里提前导出好的放映版本传到云存储，并让网页放映从这些版本里抽。
//
// 用法：
//   node _tools/publish-show-video.js        上传还没传过的版本，然后写 web/show-video.js、docs/show-video.js
//   node _tools/publish-show-video.js --off  撤下所有版本（网页恢复成随机放映、没有下载；云端文件不删）
// 公司网络需要代理时，运行前设置 HTTPS_PROXY，并设置 NODE_USE_ENV_PROXY=1。
//
// 上传时给文件加了 Content-Disposition: attachment，所以浏览器点链接就是"下载"，不会在网页里播放。
// 已经传过的记在 _export/pool/uploaded.json 里，不会重复上传。
// 放映时网页会用"指纹"核对：只有内容和导出时一致的版本才会被抽到，内容有增删后需要重新导出。
const fs = require("fs")
const path = require("path")

const root = path.resolve(__dirname, "..")
const FN = "https://ziqinghuiyilu-d0gzmlqwm75797fd9.service.tcloudbase.com/api/moments"
const KEY = "heziqing"
const dir = path.join(root, "_export", "pool")
const recordFile = path.join(dir, "uploaded.json")

function writeConfig(versions) {
  const text = `// 由 _tools/publish-show-video.js 生成：提前导出好的放映视频版本。没有版本时，网页上不显示下载。\nwindow.SHOW_VIDEO = ${JSON.stringify({ versions })}\n`
  for (const d of ["web", "docs"]) {
    const p = path.join(root, d, "show-video.js")
    if (fs.existsSync(path.dirname(p))) fs.writeFileSync(p, text)
  }
}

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

async function upload(file, niceName) {
  const prepared = await call("prepareUpload", { file: { id: `show_${Date.now()}`, name: "show.mp4", mime: "video/mp4" } })
  const up = prepared.upload || {}
  if (!up.uploadUrl) throw new Error("没有拿到直传地址")
  const headers = {
    "Content-Type": "video/mp4",
    "Content-Disposition": `attachment; filename="show.mp4"; filename*=UTF-8''${encodeURIComponent(niceName)}`
  }
  if (up.authorization) headers.Authorization = up.authorization
  if (up.token) headers["x-cos-security-token"] = up.token
  if (up.cosFileId) headers["x-cos-meta-fileid"] = up.cosFileId
  const res = await fetch(up.uploadUrl, { method: "PUT", headers, body: fs.readFileSync(file) })
  if (!res.ok) throw new Error(`上传失败 ${res.status} ${(await res.text()).slice(0, 200)}`)
  const head = await fetch(up.url, { method: "HEAD" })
  if (!head.ok) throw new Error(`上传后公开地址访问不到（${head.status}）`)
  return up.url
}

;(async () => {
  if (process.argv.includes("--off")) {
    writeConfig([])
    console.log("已撤下所有版本（网页配置已清空，记得再发布一次网页）。")
    return
  }
  const uploaded = fs.existsSync(recordFile) ? JSON.parse(fs.readFileSync(recordFile, "utf8")) : {}
  const metas = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((f) => /^v-\d+\.mp4\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")))
    : []
  if (!metas.length) throw new Error("_export/pool 里还没有导出好的版本，先运行 node _tools/render-show-pool.js")

  const versions = []
  for (const m of metas.sort((a, b) => a.seed - b.seed)) {
    const file = path.join(dir, `v-${m.seed}.mp4`)
    if (!fs.existsSync(file)) continue
    const old = uploaded[m.seed]
    let url
    if (old && old.fp === m.fp && old.url) {
      url = old.url
      console.log(`组合 ${m.seed}：已上传过，沿用`)
    } else {
      console.log(`组合 ${m.seed}：上传 ${(fs.statSync(file).size / 1048576).toFixed(1)} MB …`)
      const t0 = Date.now()
      url = await upload(file, `给紫钦-放映-${m.seed}.mp4`)
      console.log(`  完成，用时 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`)
      uploaded[m.seed] = { fp: m.fp, url }
      fs.writeFileSync(recordFile, JSON.stringify(uploaded, null, 1))
    }
    versions.push({ seed: m.seed, fp: m.fp, url, mb: m.mb, name: `给紫钦-放映-${m.seed}.mp4` })
  }
  writeConfig(versions)
  console.log(`已写入 ${versions.length} 个版本到 web/show-video.js、docs/show-video.js。`)
})().catch((e) => {
  console.error("失败：", e.message)
  process.exit(1)
})

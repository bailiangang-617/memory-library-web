// 把导出好的放映视频传到云存储，并让网页的"下载放映视频"按钮指向它。
//
// 用法：
//   node _tools/publish-show-video.js                       传 _export/给紫钦-放映.mp4
//   node _tools/publish-show-video.js --file 某个视频.mp4    传指定的文件
//   node _tools/publish-show-video.js --off                 撤下下载按钮（只改网页配置，不删云端文件）
// 公司网络需要代理时，运行前设置 HTTPS_PROXY，并设置 NODE_USE_ENV_PROXY=1。
//
// 上传时给文件加了 Content-Disposition: attachment，所以浏览器点链接就是"下载"，不会在网页里播放。
// 上传成功后会写 web/show-video.js 和 docs/show-video.js；之后照常发布网页即可。
const fs = require("fs")
const path = require("path")

const root = path.resolve(__dirname, "..")
const FN = "https://ziqinghuiyilu-d0gzmlqwm75797fd9.service.tcloudbase.com/api/moments"
const KEY = "heziqing"
const NICE_NAME = "给紫钦-放映.mp4"

const args = process.argv.slice(2)
const fileAt = args.indexOf("--file")
const FILE = path.resolve(root, fileAt > -1 ? args[fileAt + 1] : path.join("_export", NICE_NAME))

function writeConfig(obj) {
  const text = `// 由 _tools/publish-show-video.js 生成；没有 url 时，网页上不显示"下载放映视频"。\nwindow.SHOW_VIDEO = ${JSON.stringify(obj)}\n`
  for (const dir of ["web", "docs"]) {
    const p = path.join(root, dir, "show-video.js")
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

;(async () => {
  if (args.includes("--off")) {
    writeConfig({})
    console.log("已撤下下载按钮（网页配置已清空，记得再发布一次网页）。")
    return
  }
  if (!fs.existsSync(FILE)) throw new Error(`找不到视频文件：${FILE}`)
  const size = fs.statSync(FILE).size
  console.log(`准备上传：${FILE}（${(size / 1048576).toFixed(1)} MB）`)

  const prepared = await call("prepareUpload", { file: { id: `show_${Date.now()}`, name: "show.mp4", mime: "video/mp4" } })
  const up = prepared.upload || {}
  if (!up.uploadUrl) throw new Error("没有拿到直传地址")
  const headers = {
    "Content-Type": "video/mp4",
    "Content-Disposition": `attachment; filename="show.mp4"; filename*=UTF-8''${encodeURIComponent(NICE_NAME)}`
  }
  if (up.authorization) headers.Authorization = up.authorization
  if (up.token) headers["x-cos-security-token"] = up.token
  if (up.cosFileId) headers["x-cos-meta-fileid"] = up.cosFileId

  const t0 = Date.now()
  const res = await fetch(up.uploadUrl, { method: "PUT", headers, body: fs.readFileSync(FILE) })
  if (!res.ok) throw new Error(`上传失败 ${res.status} ${(await res.text()).slice(0, 200)}`)
  console.log(`上传完成，用时 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`)

  const url = up.url
  const head = await fetch(url, { method: "HEAD" })
  console.log(`公开地址：${url}`)
  console.log(`检查：HTTP ${head.status}，大小 ${head.headers.get("content-length")}，类型 ${head.headers.get("content-type")}，Content-Disposition ${head.headers.get("content-disposition")}`)
  if (!head.ok) throw new Error("上传后用公开地址访问不到，没有写入网页配置")

  writeConfig({ url, mb: Math.round(size / 1048576), name: NICE_NAME, at: new Date().toISOString().slice(0, 10) })
  console.log("已写入 web/show-video.js、docs/show-video.js。")
})().catch((e) => {
  console.error("失败：", e.message)
  process.exit(1)
})

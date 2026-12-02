// 不开浏览器，直接把"放映"的时间线打印出来：每一幕几点开始、放什么字。
// 用来检查文案、挑选的句子、总时长。数据来自 _tools/backup 里最新的备份。
// 用法：node _tools/show-preview.js [备份文件路径]
const fs = require("fs")
const path = require("path")
const Show = require("../web/show.js")

function latestBackup() {
  const dir = path.join(__dirname, "backup")
  const list = fs.readdirSync(dir).filter((n) => /^moments-.*\.json$/.test(n)).sort()
  return path.join(dir, list[list.length - 1])
}

// 和网页里 app.js 的 showSnapshot() 保持同一套规则
function snapshotFrom(entriesRaw) {
  const entries = Object.values(entriesRaw)
  const who = /\n\n<!--who:\w+-->$/
  const clean = (b) => String(b || "").replace(who, "")
  const isMeta = (e) => /^e_site_/.test(e.id) || /<!--(archive|backdrop|bgm)-->/.test(e.body || "") || /^册子/.test(e.title || "")
  const isTrial = (e) => !!e.demo || String(e.title || "").startsWith("试片")
  const isToyou = (e) => e.type === "toyou" || String(e.body || "").includes("<!--toyou-->")
  const imgsOf = (e) => {
    const thumbs = new Map()
    ;(e.files || []).forEach((f) => {
      if (f.name === "__thumb") thumbs.set(String(f.id).replace(/_t$/, ""), f.url)
    })
    return (e.files || [])
      .filter((f) => f.name !== "__thumb" && f.mime && f.mime.startsWith("image/"))
      .map((f) => ({ src: f.url, thumb: thumbs.get(f.id) || f.url }))
  }
  const archive = entries.filter((e) => /<!--archive-->/.test(e.body || "")).sort((a, b) => b.happenedAt - a.happenedAt)[0]
  let dates = []
  if (archive) {
    try {
      dates = JSON.parse(clean(archive.body).replace("<!--archive-->", "").trim()).dates || []
    } catch (e) {}
  }
  return {
    now: Date.now(),
    entries: entries
      .filter((e) => !isMeta(e) && !isTrial(e) && !isToyou(e))
      .map((e) => ({ id: e.id, title: e.title, body: clean(e.body), at: e.happenedAt || e.createdAt, images: imgsOf(e) })),
    toyous: entries
      .filter(isToyou)
      .map((e) => ({ id: e.id, body: clean(e.body).replace(/<!--[\s\S]*?-->/g, ""), at: e.createdAt || e.happenedAt, images: imgsOf(e) })),
    dates
  }
}

function fmt(s) {
  const m = Math.floor(s / 60)
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`
}

if (require.main === module) {
  const file = process.argv[2] || latestBackup()
  const snap = snapshotFrom(JSON.parse(fs.readFileSync(file, "utf8")))
  const tl = Show.build(snap)
  console.log(`数据：${path.basename(file)}`)
  console.log(`总时长 ${fmt(tl.duration)}（${tl.duration.toFixed(1)} 秒），${tl.scenes.length} 幕，${snap.entries.length} 组照片，${snap.toyous.length} 条想你\n`)
  tl.chapters.forEach((c) => console.log(`[${fmt(c.start)}] ── ${c.name}`))
  console.log("")
  tl.scenes.forEach((s) => {
    let text = ""
    if (s.kind === "card") text = s.lines.map((l) => l.text || "—").join(" / ")
    else if (s.kind === "photo" || s.kind === "pol") text = `${s.title || "(无标题)"} ｜ ${s.quote || ""}`
    else if (s.kind === "words") text = `${s.stamp} ｜ ${s.text}${s.warn ? `   ⚠ 这条原话里没挑到合适的句子，已换成概括句（id: ${s.letterId}）` : ""}`
    else if (s.kind === "date") text = `${s.kicker} ${s.title} ${s.headWord} ${s.to}${s.label} ｜ ${s.sub}`
    else if (s.kind === "stats") text = s.rows.map((r) => `${r.to}${r.label}`).join(" / ")
    else if (s.kind === "mosaic") text = s.line
    console.log(`[${fmt(s.start)}] ${s.kind.padEnd(6)} ${s.dur.toFixed(1).padStart(4)}s  ${text}`)
  })
}

module.exports = { snapshotFrom }

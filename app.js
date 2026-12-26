const ACCESS = {
  heziqing: "edit",
  hzq: "view"
}
const DB_NAME = "our-moments-v1"

const KINDS = [
  { type: "photo", label: "照片集" },
  { type: "chat", label: "聊天摘录" },
  { type: "letter", label: "电子信" },
  { type: "note", label: "一句话" }
]
const ARCHIVE_ID = "e_site_archive"
const BODY_MAX = 1500
const TITLE_MAX = 20

const MONTHS = ["正月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "十二月"]
const CN_NUM = ["〇", "一", "二", "三", "四", "五", "六", "七", "八", "九"]
const SEASONS = ["冬", "春", "夏", "秋"]

const state = {
  tab: "door",
  entries: [],
  view: null,
  compose: "photo",
  about: "us",
  openYears: {},
  fileId: "",
  slide: 0,
  dayKey: "",
  sheetGallery: [],
  sheetEntries: [],
  peek: -1,
  albumSwiped: false,
  draftFiles: [],
  draftUrls: [],
  draftTitle: "",
  draftWhen: "",
  draftBody: "",
  draftDateId: "",
  archive: "",
  foldOpen: {},
  editDateId: "",
  editTovouId: "",
  draftToyouTitle: "",
  editComposeId: "",
  recentShown: 4,
  keptFiles: [],
  tale: { book: "", phase: "wall", index: 0, scenes: [] }
}

let dbPromise = null
let memoryOnly = false
const memoryDb = { entries: [] }
const urlCache = new Map()
let crop = null
let taleWait = 0

function $(id) {
  return document.getElementById(id)
}

function gateCode() {
  return String(sessionStorage.getItem("om_ok") || sessionStorage.getItem("om_key") || "").trim().toLowerCase()
}

function canWrite() {
  return gateCode() === "heziqing"
}

function rememberGate(code) {
  const key = String(code || "").trim().toLowerCase()
  if (!ACCESS[key] && key !== "1") return
  const pass = key === "1" ? "heziqing" : key
  sessionStorage.setItem("om_ok", pass)
  sessionStorage.setItem("om_key", pass)
  sessionStorage.setItem("om_role", pass === "heziqing" ? "edit" : "view")
}

function gateOpen() {
  const code = gateCode()
  if (code === "1" || ACCESS[code]) {
    rememberGate(code === "1" ? "heziqing" : code)
    return true
  }
  return false
}

function lockTheBook() {
  sessionStorage.removeItem("om_ok")
  sessionStorage.removeItem("om_key")
  sessionStorage.removeItem("om_role")
  document.body.classList.remove("is-view", "is-memo", "has-sheet")
  $("app")?.classList.add("hidden")
  $("gate")?.classList.remove("hidden")
  if ($("gate-input")) $("gate-input").value = ""
  $("gate-error")?.classList.add("hidden")
}

function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

function flashNote(text) {
  const el = $("flash-note")
  if (!el) return
  el.textContent = text
  el.classList.add("on")
  clearTimeout(flashNote.timer)
  flashNote.timer = setTimeout(() => el.classList.remove("on"), 1600)
}

function kindLabel(type) {
  if (type === "video") return "照片集"
  if (type === "chat") return "聊天"
  if (type === "note") return "一句话"
  if (type === "toyou") return "想你"
  return (KINDS.find((item) => item.type === type) || {}).label || type
}

function openDb() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("IndexedDB 打开超时")), 4000)
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore("entries", { keyPath: "id" })
    }
    req.onsuccess = () => {
      clearTimeout(timer)
      resolve(req.result)
    }
    req.onerror = () => {
      clearTimeout(timer)
      memoryOnly = true
      resolve(null)
    }
  }).catch(() => {
    memoryOnly = true
    return null
  })
  return dbPromise
}

function getAll() {
  return openDb().then((db) => {
    if (memoryOnly || !db) return memoryDb.entries.slice()
    return new Promise((resolve, reject) => {
      const req = db.transaction("entries", "readonly").objectStore("entries").getAll()
      req.onsuccess = () => resolve(req.result || [])
      req.onerror = () => reject(req.error)
    })
  })
}

async function persistEntry(entry) {
  if (!canWrite()) throw new Error("这本册子只能看")
  const packed = withWho(entry)
  if (Cloud.on()) return fromStored(await Cloud.save(packed))
  await putEntry(packed)
  return fromStored(packed)
}

function putEntry(entry) {
  return openDb().then((db) => {
    if (memoryOnly || !db) {
      const i = memoryDb.entries.findIndex((row) => row.id === entry.id)
      if (i > -1) memoryDb.entries[i] = entry
      else memoryDb.entries.push(entry)
      return
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction("entries", "readwrite")
      tx.objectStore("entries").put(entry)
      tx.oncomplete = resolve
      tx.onerror = () => reject(tx.error)
    })
  })
}

function deleteEntry(id) {
  return openDb().then((db) => {
    if (memoryOnly || !db) {
      memoryDb.entries = memoryDb.entries.filter((row) => row.id !== id)
      return
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction("entries", "readwrite")
      tx.objectStore("entries").delete(id)
      tx.oncomplete = resolve
      tx.onerror = () => reject(tx.error)
    })
  })
}

// 云端内容的本地副本：直接进放映时先用它开场（云端读取要 3~5 秒），同时在后台读最新的，下一次放映就是新的
const LIST_CACHE = "om_list_cache_v1"
function writeListCache(list) {
  try {
    localStorage.setItem(LIST_CACHE, JSON.stringify(list))
  } catch (error) {
    // 存不下就算了，只是下次开场慢一点
  }
}
function readListCache() {
  try {
    const list = JSON.parse(localStorage.getItem(LIST_CACHE) || "null")
    return Array.isArray(list) && list.length ? list : null
  } catch (error) {
    return null
  }
}
function sortedEntries(list) {
  return list.map(fromStored).sort((a, b) => (b.happenedAt || 0) - (a.happenedAt || 0))
}

async function loadAll() {
  if (window.Cloud && Cloud.on()) {
    await Cloud.ready()
    const list = await Cloud.list()
    writeListCache(list)
    state.entries = sortedEntries(list)
    return
  }
  const entries = await getAll()
  state.entries = entries.map(fromStored).sort((a, b) => (b.happenedAt || 0) - (a.happenedAt || 0))
}

function fileUrl(file) {
  if (!file) return ""
  if (file.url) return file.url
  if (file.fileID) {
    const path = String(file.fileID).replace(/^cloud:\/\/[^/]+\//, "")
    if (path && path !== file.fileID) {
      return `https://7a69-ziqinghuiyilu-d0gzmlqwm75797fd9-1485207164.tcb.qcloud.la/${path}`
    }
  }
  if (!file.blob) return ""
  if (!urlCache.has(file.id)) urlCache.set(file.id, URL.createObjectURL(file.blob))
  return urlCache.get(file.id)
}

// 小缩略图：墙和小格子只用它，点开才看原图。没有缩略图就退回原图。
function thumbSrc(file) {
  if (!file) return ""
  if (file.thumbUrl) return file.thumbUrl
  if (file.thumbFileID) {
    const path = String(file.thumbFileID).replace(/^cloud:\/\/[^/]+\//, "")
    if (path && path !== file.thumbFileID) {
      return `https://7a69-ziqinghuiyilu-d0gzmlqwm75797fd9-1485207164.tcb.qcloud.la/${path}`
    }
  }
  if (file.thumbBlob) {
    const key = `${file.id}_t`
    if (!urlCache.has(key)) urlCache.set(key, URL.createObjectURL(file.thumbBlob))
    return urlCache.get(key)
  }
  return ""
}

// 放映专用的小视频（10 秒、720p、H.264）：比原视频小得多，网页里播放不卡。没有就返回空，调用方退回原视频。
function clipSrc(file) {
  if (!file) return ""
  if (file.clipUrl) return file.clipUrl
  if (file.clipFileID) {
    const path = String(file.clipFileID).replace(/^cloud:\/\/[^/]+\//, "")
    if (path && path !== file.clipFileID) {
      return `https://7a69-ziqinghuiyilu-d0gzmlqwm75797fd9-1485207164.tcb.qcloud.la/${path}`
    }
  }
  return ""
}

const THUMB_EDGE = 320

async function makeThumbBlob(file) {
  const mime = file.type || ""
  const isVideo = mime.startsWith("video/")
  if (!isVideo && !mime.startsWith("image/")) return null
  let source = null
  let width = 0
  let height = 0
  let cleanup = () => {}
  try {
    if (isVideo) {
      const url = URL.createObjectURL(file)
      cleanup = () => URL.revokeObjectURL(url)
      const video = document.createElement("video")
      video.muted = true
      video.playsInline = true
      video.preload = "auto"
      video.src = url
      await new Promise((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error("timeout")), 8000)
        video.onloadeddata = () => {
          video.currentTime = Math.min(0.5, (video.duration || 1) / 2)
        }
        video.onseeked = () => {
          window.clearTimeout(timer)
          resolve()
        }
        video.onerror = () => {
          window.clearTimeout(timer)
          reject(new Error("video"))
        }
      })
      source = video
      width = video.videoWidth
      height = video.videoHeight
    } else {
      let bitmap = null
      if (window.createImageBitmap) {
        try {
          bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
        } catch (error) {
          try {
            bitmap = await createImageBitmap(file)
          } catch (error2) {
            bitmap = null
          }
        }
      }
      if (bitmap) {
        source = bitmap
        cleanup = () => bitmap.close && bitmap.close()
      } else {
        const url = URL.createObjectURL(file)
        cleanup = () => URL.revokeObjectURL(url)
        const img = new Image()
        await new Promise((resolve, reject) => {
          img.onload = resolve
          img.onerror = () => reject(new Error("image"))
          img.src = url
        })
        source = img
      }
      width = source.naturalWidth || source.width
      height = source.naturalHeight || source.height
    }
    if (!source || !width || !height) return null
    const scale = Math.min(1, THUMB_EDGE / Math.max(width, height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height)
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8))
  } catch (error) {
    return null
  } finally {
    cleanup()
  }
}

// 墙上的图只在快滚到屏幕附近时才去取，离得远的不下载也不解码
let lazyObserver = null

function loadLazyImg(img) {
  const src = img.getAttribute("data-src")
  if (!src) return
  img.src = src
  img.removeAttribute("data-src")
}

// 观察器只建一次，反复调用只是把新出现的图补进来（墙上的图会被复制、重写，旧写法会漏观察）
function observeLazyImages(root) {
  const imgs = Array.from((root || document).querySelectorAll("img[data-src]"))
  if (!imgs.length) return
  if (!("IntersectionObserver" in window)) {
    imgs.forEach(loadLazyImg)
    return
  }
  if (!lazyObserver) {
    lazyObserver = new IntersectionObserver((list) => {
      for (const item of list) {
        if (!item.isIntersecting) continue
        loadLazyImg(item.target)
        lazyObserver.unobserve(item.target)
      }
    }, { rootMargin: "160px 480px 160px 480px" })
  }
  imgs.forEach((img) => lazyObserver.observe(img))
}

// 图片加载失败：先原地重试两次，再退回原图，原图也失败再重试两次；之后等网络恢复时再补一轮
const IMG_RETRY_MS = [700, 1800]
function imgFail(img) {
  if (!img || !img.isConnected) return
  const tries = Number(img.dataset.tries || 0)
  const full = img.dataset.full
  const onFull = !!full && img.dataset.stage === "full"
  const wait = IMG_RETRY_MS[tries % IMG_RETRY_MS.length]
  if (tries < 2 || (onFull && tries < 4)) {
    img.dataset.tries = String(tries + 1)
    window.setTimeout(() => {
      if (!img.isConnected) return
      const cur = img.getAttribute("src")
      if (!cur) return
      img.removeAttribute("src")
      img.src = cur
    }, wait)
    return
  }
  if (full && !onFull) {
    img.dataset.stage = "full"
    img.dataset.tries = "2"
    img.src = full
    return
  }
  img.dataset.dead = "1"
}

function reviveBrokenImages() {
  document.querySelectorAll("img").forEach((img) => {
    if (!img.getAttribute("src") || !img.complete || img.naturalWidth) return
    img.dataset.tries = "0"
    delete img.dataset.dead
    const cur = img.getAttribute("src")
    img.removeAttribute("src")
    img.src = cur
  })
  observeLazyImages(document)
}
// 墙是靠 CSS 动画在平移的，浏览器对这种“只在合成层里移动”的元素，可能很久都不给 IntersectionObserver 发通知，
// 所以再加一个轻量的定时巡检：只量还没加载的图，进到屏幕附近就加载
function sweepLazyImages() {
  if (document.hidden) return
  const pending = document.querySelectorAll("img[data-src]")
  if (!pending.length) return
  const vw = window.innerWidth
  const vh = window.innerHeight
  for (const img of pending) {
    const box = img.getBoundingClientRect()
    if (!box.width && !box.height) continue
    if (box.right < -480 || box.left > vw + 480 || box.bottom < -160 || box.top > vh + 160) continue
    loadLazyImg(img)
    if (lazyObserver) lazyObserver.unobserve(img)
  }
}
window.setInterval(sweepLazyImages, 400)

// 不管是哪段代码重写了页面，新出现的待加载图都自动补进观察
if ("MutationObserver" in window) {
  let lazyPending = false
  new MutationObserver(() => {
    if (lazyPending) return
    lazyPending = true
    window.requestAnimationFrame(() => {
      lazyPending = false
      observeLazyImages(document)
    })
  }).observe(document.documentElement, { childList: true, subtree: true })
}
window.addEventListener("online", reviveBrokenImages)
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) reviveBrokenImages()
})

function inferWho(entry) {
  if (entry.who) return entry.who
  if (entry.type === "chat" || entry.type === "letter" || entry.type === "note" || entry.type === "toyou") return "words"
  return "us"
}

function stripTovouMeta(text) {
  return String(text || "")
    .replace(/\n*<!--toyou-->/g, "")
    .replace(/\n*<!--date:[a-zA-Z0-9_-]+-->/g, "")
    .replace(/\n*<!--undated-->/g, "")
    .trim()
}

function packTovouBody(text, dateId, dated) {
  const bits = [stripTovouMeta(text), "", "<!--toyou-->"]
  if (dateId) bits.push(`<!--date:${dateId}-->`)
  if (!dated) bits.push("<!--undated-->")
  return bits.join("\n")
}

function isTovou(entry) {
  return entry.type === "toyou" || String(entry.body || "").includes("<!--toyou-->")
}

function withWho(entry) {
  const who = inferWho(entry)
  let body = String(entry.body || "").replace(/\n\n<!--who:\w+-->$/, "")
  if (entry.type === "toyou") {
    body = packTovouBody(body, entry.dateId, entry.dated !== false)
  }
  return { ...entry, who, body: `${body}\n\n<!--who:${who}-->` }
}

function fromStored(entry) {
  const raw = String(entry.body || "")
  const match = raw.match(/\n\n<!--who:(\w+)-->$/)
  let body = raw.replace(/\n\n<!--who:\w+-->$/, "")
  const miss = entry.type === "toyou" || body.includes("<!--toyou-->")
  const dateId = (body.match(/<!--date:([a-zA-Z0-9_-]+)-->/) || [])[1] || ""
  const dated = miss ? !body.includes("<!--undated-->") : entry.dated !== false
  if (miss) body = stripTovouMeta(body)
  return {
    ...entry,
    type: miss ? "toyou" : entry.type,
    body,
    dateId: miss ? dateId : (entry.dateId || ""),
    dated,
    who: match ? match[1] : inferWho(entry)
  }
}

function cnYear(year) {
  return String(year).split("").map((d) => CN_NUM[Number(d)] || d).join("")
}

function formatDay(ts) {
  const d = new Date(ts || Date.now())
  return `${MONTHS[d.getMonth()]}${d.getDate()}日`
}

function seasonOf(ts) {
  const month = new Date(ts || Date.now()).getMonth()
  if (month === 11 || month < 2) return 0
  if (month < 5) return 1
  if (month < 8) return 2
  return 3
}

function seasonLabel(ts) {
  const d = new Date(ts || Date.now())
  return `${cnYear(d.getFullYear())}  ·  ${SEASONS[seasonOf(ts)]}`
}

function seasonKey(ts) {
  const d = new Date(ts || Date.now())
  return `${d.getFullYear()}-${seasonOf(ts)}`
}

function groupedEntries(list) {
  const groups = []
  for (const entry of list) {
    const key = seasonKey(entry.happenedAt)
    const last = groups[groups.length - 1]
    if (!last || last.key !== key) {
      groups.push({ key, label: seasonLabel(entry.happenedAt), items: [entry] })
    } else {
      last.items.push(entry)
    }
  }
  return groups
}

function isArchive(entry) {
  return entry.id === ARCHIVE_ID || String(entry.body || "").includes("<!--archive-->")
}

function isBackdrop(entry) {
  return entry.id === "e_site_backdrop" || String(entry.body || "").includes("<!--backdrop-->")
}

const BGM_FLOWERS_ID = "flowers"
const BGM_ONEPLUSONE_ID = "one-plus-one"
const BGM_MAX_TRACKS = 8
const BGM_MAX_BYTES = 12 * 1024 * 1024

function isBgm(entry) {
  return entry.id === "e_site_bgm" || String(entry.body || "").includes("<!--bgm-->")
}

function bgmEntry() {
  return state.entries.find(isBgm)
}

function flowersBgmUrl() {
  return "./bgm-flowers.mp3?v=20261201a"
}

function bgmActiveFromEntry(entry) {
  const match = String(entry?.body || "").match(/<!--bgm-active:([a-zA-Z0-9_-]+)-->/)
  return match ? match[1] : ""
}

function bgmBody(activeId) {
  if (!activeId) return "<!--bgm-->"
  return `<!--bgm-->\n<!--bgm-active:${activeId}-->`
}

function bgmFiles(entry) {
  return (entry?.files || []).filter((item) => {
    const mime = String(item.mime || "")
    const name = String(item.name || "")
    return mime.startsWith("audio/") || /\.(mp3|m4a|aac)$/i.test(name)
  })
}

function keepBgmFile(file) {
  const next = {
    id: file.id,
    name: file.name,
    mime: file.mime || "audio/mpeg",
    url: file.url || "",
    fileID: file.fileID || ""
  }
  if (!next.url && file.blob) next.blob = file.blob
  return next
}

function bgmTracks() {
  const custom = bgmFiles(bgmEntry()).map((file) => ({
    id: file.id,
    name: file.name || "你的音乐",
    url: fileUrl(file),
    custom: true
  })).filter((item) => item.url)
  return [{
    id: BGM_FLOWERS_ID,
    name: "那些花儿 · 范玮琪",
    url: flowersBgmUrl(),
    custom: false,
    credit: "范玮琪 · 那些花儿"
  }, {
    id: BGM_ONEPLUSONE_ID,
    name: "1+1=2 · 邹念慈",
    url: "./bgm-one-plus-one.mp3?v=20261225a",
    custom: false,
    credit: "邹念慈 · 1+1=2"
  }].concat(custom)
}

// 打开时默认播放的那首：能写的人以云端为准，只读的人以这台设备为准
function bgmDefaultId() {
  const tracks = bgmTracks()
  const ids = new Set(tracks.map((item) => item.id))
  const local = localBgmDefault()
  const stored = bgmActiveFromEntry(bgmEntry())
  const order = canWrite() ? [stored, local] : [local, stored]
  for (const id of order) {
    if (id && ids.has(id)) return id
  }
  const mine = tracks.find((item) => item.custom)
  if (mine) return mine.id
  return BGM_FLOWERS_ID
}

// 这一次打开里临时换的歌优先，没换过就用默认的
function bgmActiveId() {
  const ids = new Set(bgmTracks().map((item) => item.id))
  const now = sessionStorage.getItem("om_bgm_track")
  if (now && ids.has(now)) return now
  return bgmDefaultId()
}

function bgmCurrent() {
  const tracks = bgmTracks()
  return tracks.find((item) => item.id === bgmActiveId()) || tracks[0]
}

function bgmUrl() {
  return bgmCurrent().url
}

function localBgmDefault() {
  try {
    return localStorage.getItem("om_bgm_default") || ""
  } catch (err) {
    return ""
  }
}

function saveLocalBgmDefault(id) {
  try {
    localStorage.setItem("om_bgm_default", id)
  } catch (err) {
    // 隐私模式下存不了，就只在这一次打开里生效
  }
}

function rememberBgmTrack(id) {
  if (sessionStorage.getItem("om_bgm_track") !== id) {
    const track = bgmTracks().find((item) => item.id === id)
    if (track) logVisit("music", `换歌「${String(track.name).slice(0, 14)}」`)
  }
  sessionStorage.setItem("om_bgm_track", id)
}

function updateBgmDock() {
  const many = bgmTracks().length > 1
  $("bgm-prev")?.classList.toggle("hidden", !many)
  $("bgm-next")?.classList.toggle("hidden", !many)
}

function applyBgm() {
  const audio = $("bgm")
  const btn = $("bgm-btn")
  if (!audio) return
  const track = bgmCurrent()
  const next = track.url
  if (btn) {
    btn.title = track.custom ? `${track.name}（你放上来的）` : track.credit
    btn.setAttribute("aria-label", `背景音乐 ${track.name}`)
  }
  updateBgmDock()
  if (audio.dataset.src === next) return
  const keepOn = sessionStorage.getItem("om_bgm") !== "off" && !audio.paused
  audio.src = next
  audio.dataset.src = next
  audio.volume = 1
  if (keepOn) audio.play().catch(() => {})
}

function backdropEntry() {
  return state.entries.find(isBackdrop)
}

function backdropUrl() {
  const entry = backdropEntry()
  const file = (entry?.files || []).find((item) => item.mime && item.mime.startsWith("image/"))
  return fileUrl(file)
}

function applyBackdrop() {
  const url = backdropUrl()
  const layer = $("backdrop")
  const img = $("backdrop-img")
  document.body.classList.toggle("has-backdrop", !!url)
  if (layer) layer.classList.toggle("hidden", !url)
  if (img) img.src = url || ""
}

function backdropFrame() {
  const width = Math.max(window.innerWidth || 360, 280)
  const height = Math.min(window.innerHeight * 0.58, 560)
  return { width, height, ratio: width / Math.max(height, 1) }
}

function cropOpen() {
  return !!(crop && !$("cropper")?.classList.contains("hidden"))
}

async function fileToObjectUrl(file) {
  if (file.blob) return { url: URL.createObjectURL(file.blob), revoke: true, name: file.name, mime: file.mime || "image/jpeg" }
  const remote = fileUrl(file)
  if (!remote) throw new Error("这张照片打不开")
  try {
    const res = await fetch(remote)
    if (!res.ok) throw new Error("读不到这张照片")
    const blob = await res.blob()
    return { url: URL.createObjectURL(blob), revoke: true, name: file.name, mime: file.mime || blob.type || "image/jpeg" }
  } catch (error) {
    return { url: remote, revoke: false, name: file.name, mime: file.mime || "image/jpeg" }
  }
}

async function openBackdropCrop(file) {
  const image = file && file.mime && file.mime.startsWith("image/") ? file : null
  if (!image) return alert("请先选一张照片")
  const source = await fileToObjectUrl(image)
  const layer = $("cropper")
  if (!layer) return
  closeCropper()
  const frame = backdropFrame()
  crop = {
    url: source.url,
    revoke: source.revoke,
    name: source.name || "backdrop.jpg",
    mime: source.mime,
    nw: 0,
    nh: 0,
    dw: 0,
    dh: 0,
    ox: 0,
    oy: 0,
    winX: 0,
    winY: 0,
    winW: 0,
    winH: 0,
    zoom: 1,
    ratio: frame.ratio,
    drag: null,
    pinch: null
  }
  document.body.classList.add("has-cropper")
  layer.classList.remove("hidden")
  layer.innerHTML = `
    <div class="cropper-card">
      <p class="kicker">裁进封面</p>
      <h2>选能看见的这一条</h2>
      <p class="crop-size" id="crop-size"></p>
      <p class="muted">封面背景只会留下屏幕上方一条横幅。亮着的金框就是现在这台设备上实际能看见的范围，框外会被裁掉。可拖动金框，也可把框收小，再对准想留下的地方。</p>
      <div class="crop-board" id="crop-board">
        <img id="crop-full" alt="" />
        <div class="crop-frame" id="crop-frame"></div>
      </div>
      <label class="crop-zoom">
        <span>框里看得更近</span>
        <input id="crop-zoom" type="range" min="1" max="2.6" step="0.01" value="1" />
      </label>
      <div class="crop-live">
        <span>封面上会是这样</span>
        <div class="crop-live-bar" id="crop-live"><img id="crop-live-img" alt="" /></div>
      </div>
      <div class="row-btns">
        <button class="btn plain" data-act="crop-cancel" type="button">取消</button>
        <button class="btn primary" data-act="crop-ok" type="button">用这一条</button>
      </div>
    </div>
  `
  const img = $("crop-full")
  const live = $("crop-live-img")
  img.onload = () => {
    crop.nw = img.naturalWidth
    crop.nh = img.naturalHeight
    layoutCrop(true)
  }
  img.onerror = () => alert("这张照片打不开")
  img.src = crop.url
  if (live) live.src = crop.url
}

function closeCropper() {
  const layer = $("cropper")
  if (crop?.revoke && crop.url) URL.revokeObjectURL(crop.url)
  crop = null
  document.body.classList.remove("has-cropper")
  if (layer) {
    layer.classList.add("hidden")
    layer.innerHTML = ""
  }
}

function clampCrop() {
  if (!crop) return
  crop.winX = Math.min(Math.max(0, crop.winX), Math.max(0, crop.dw - crop.winW))
  crop.winY = Math.min(Math.max(0, crop.winY), Math.max(0, crop.dh - crop.winH))
}

function layoutCrop(reset) {
  if (!crop || !crop.nw) return
  const board = $("crop-board")
  const img = $("crop-full")
  const frame = $("crop-frame")
  const size = $("crop-size")
  if (!board || !img || !frame) return
  crop.ratio = backdropFrame().ratio
  const fit = Math.min(board.clientWidth / crop.nw, board.clientHeight / crop.nh)
  crop.dw = crop.nw * fit
  crop.dh = crop.nh * fit
  crop.ox = (board.clientWidth - crop.dw) / 2
  crop.oy = (board.clientHeight - crop.dh) / 2
  const maxW = crop.dw / crop.dh >= crop.ratio ? crop.dh * crop.ratio : crop.dw
  const maxH = maxW / crop.ratio
  crop.winW = maxW / crop.zoom
  crop.winH = maxH / crop.zoom
  if (reset) {
    crop.winX = (crop.dw - crop.winW) / 2
    crop.winY = Math.max(0, (crop.dh - crop.winH) * 0.28)
  }
  clampCrop()
  img.style.width = `${crop.dw}px`
  img.style.height = `${crop.dh}px`
  img.style.left = `${crop.ox}px`
  img.style.top = `${crop.oy}px`
  frame.style.width = `${crop.winW}px`
  frame.style.height = `${crop.winH}px`
  frame.style.left = `${crop.ox + crop.winX}px`
  frame.style.top = `${crop.oy + crop.winY}px`
  const live = backdropFrame()
  if (size) size.textContent = `现在这台设备上，封面能看见的大约是 ${Math.round(live.width)} × ${Math.round(live.height)} 的一条横幅。`
  layoutCropLive()
}

function layoutCropLive() {
  const bar = $("crop-live")
  const img = $("crop-live-img")
  if (!crop || !bar || !img || !crop.dw) return
  const scale = bar.clientWidth / crop.winW
  img.style.width = `${crop.dw * scale}px`
  img.style.height = `${crop.dh * scale}px`
  img.style.left = `${-crop.winX * scale}px`
  img.style.top = `${-crop.winY * scale}px`
}

function moveCropBy(dx, dy) {
  if (!crop) return
  crop.winX += dx
  crop.winY += dy
  clampCrop()
  layoutCrop(false)
}

function setCropZoom(zoom, aroundX, aroundY) {
  if (!crop) return
  const next = Math.min(2.6, Math.max(1, zoom))
  const cx = aroundX == null ? crop.winX + crop.winW / 2 : aroundX
  const cy = aroundY == null ? crop.winY + crop.winH / 2 : aroundY
  const px = (cx - crop.winX) / crop.winW
  const py = (cy - crop.winY) / crop.winH
  crop.zoom = next
  const maxW = crop.dw / crop.dh >= crop.ratio ? crop.dh * crop.ratio : crop.dw
  crop.winW = maxW / crop.zoom
  crop.winH = crop.winW / crop.ratio
  crop.winX = cx - crop.winW * px
  crop.winY = cy - crop.winH * py
  clampCrop()
  layoutCrop(false)
}

async function confirmCrop() {
  if (!crop) return
  const img = $("crop-full")
  if (!img || !crop.nw) throw new Error("照片还没准备好")
  const sx = crop.winX / crop.dw * crop.nw
  const sy = crop.winY / crop.dh * crop.nh
  const sw = crop.winW / crop.dw * crop.nw
  const sh = crop.winH / crop.dh * crop.nh
  const outW = Math.min(2000, Math.max(640, Math.round(sw)))
  const outH = Math.max(1, Math.round(outW / crop.ratio))
  const canvas = document.createElement("canvas")
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext("2d")
  try {
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH)
  } catch (error) {
    throw new Error("这张云端照片没法在这里裁，请到写下里重新选一次文件。")
  }
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92))
  if (!blob) throw new Error("裁剪失败")
  await saveBackdrop([{
    id: uid("f"),
    name: "backdrop.jpg",
    mime: "image/jpeg",
    blob
  }])
  closeCropper()
  render()
}

async function saveBackdrop(files) {
  const image = (files || []).find((item) => item.mime && item.mime.startsWith("image/"))
  if (!image) return alert("请先选一张照片")
  const prev = backdropEntry()
  await persistEntry({
    id: prev?.id || "e_site_backdrop",
    objectId: prev?.objectId,
    type: "note",
    title: "册子背景",
    body: "<!--backdrop-->",
    who: "words",
    happenedAt: Date.now(),
    createdAt: prev?.createdAt || Date.now(),
    files: [image]
  })
  await loadAll()
  applyBackdrop()
}

async function clearBackdrop() {
  const prev = backdropEntry()
  if (!prev) return
  if (Cloud.on()) await Cloud.remove(prev)
  else await deleteEntry(prev.id)
  await loadAll()
  applyBackdrop()
}

function isOwnMp3(file) {
  const mime = String(file.mime || file.type || "").toLowerCase()
  const name = String(file.name || "")
  return mime === "audio/mpeg" || mime === "audio/mp3" || mime === "audio/x-mpeg" || mime.startsWith("audio/") || mime === "application/octet-stream" || /\.(mp3|m4a|aac)$/i.test(name)
}

async function persistBgmEntry({ files, activeId }) {
  const prev = bgmEntry()
  await persistEntry({
    id: prev?.id || "e_site_bgm",
    objectId: prev?.objectId,
    type: "note",
    title: "册子背景音乐",
    body: bgmBody(activeId),
    who: "words",
    happenedAt: prev?.happenedAt || Date.now(),
    createdAt: prev?.createdAt || Date.now(),
    files
  })
  rememberBgmTrack(activeId)
  saveLocalBgmDefault(activeId)
  await loadAll()
  applyBgm()
  startBgm()
}

async function saveBgm(incoming) {
  const added = (incoming || []).filter(isOwnMp3)
  if (!added.length) return alert("请放入你自己的 MP3")
  for (const audio of added) {
    const blob = audio.blob || audio
    if (blob.size > BGM_MAX_BYTES) return alert(`${audio.name || "这首"}请小于 12MB`)
  }
  const prev = bgmEntry()
  const existing = bgmFiles(prev).map(keepBgmFile)
  const have = new Set(existing.map((file) => String(file.name || "").toLowerCase()))
  const fresh = []
  for (const audio of added) {
    const name = String(audio.name || "bgm.mp3")
    if (have.has(name.toLowerCase())) continue
    have.add(name.toLowerCase())
    fresh.push({
      id: audio.id || uid("f"),
      name,
      mime: audio.mime || "audio/mpeg",
      blob: audio.blob || audio
    })
  }
  if (!fresh.length) return alert("这些歌已经在列表里了")
  if (existing.length + fresh.length > BGM_MAX_TRACKS) {
    return alert(`最多放 ${BGM_MAX_TRACKS} 首`)
  }
  await persistBgmEntry({
    files: existing.concat(fresh),
    activeId: fresh[0].id
  })
}

// 点歌名：这一次先听它，下次打开还是默认的那首
function selectBgm(id) {
  rememberBgmTrack(id)
  applyBgm()
  startBgm()
}

// 设为默认：以后每次打开都先播它
async function setBgmDefault(id) {
  rememberBgmTrack(id)
  saveLocalBgmDefault(id)
  if (canWrite()) {
    const prev = bgmEntry()
    if (!prev || bgmActiveFromEntry(prev) !== id) {
      await persistBgmEntry({
        files: prev ? bgmFiles(prev).map(keepBgmFile) : [],
        activeId: id
      })
      return
    }
  }
  applyBgm()
  startBgm()
}

function paintBgmList() {
  const list = document.querySelector(".bgm-list")
  if (!list) return
  const active = bgmActiveId()
  list.querySelectorAll("li").forEach((li) => {
    const pick = li.querySelector("[data-act='play-bgm']")
    const on = pick?.dataset.id === active
    li.classList.toggle("on", on)
    const now = li.querySelector(".bgm-now")
    if (on && pick && !now) pick.insertAdjacentHTML("afterend", `<span class="bgm-now">正在听</span>`)
    if (!on && now) now.remove()
  })
}

function skipBgm(dir) {
  const tracks = bgmTracks()
  if (tracks.length < 2) return
  const index = tracks.findIndex((item) => item.id === bgmActiveId())
  const next = tracks[(index + dir + tracks.length) % tracks.length]
  rememberBgmTrack(next.id)
  applyBgm()
  paintBgmList()
  if (sessionStorage.getItem("om_bgm") === "off") return
  sessionStorage.setItem("om_bgm", "on")
  const audio = $("bgm")
  const btn = $("bgm-btn")
  if (!audio || !btn) return
  audio.play().catch(() => {})
  btn.classList.remove("off")
}

async function removeBgmTrack(id) {
  const prev = bgmEntry()
  if (!prev) return
  const files = bgmFiles(prev).filter((file) => file.id !== id).map(keepBgmFile)
  if (!files.length) {
    await clearBgm()
    return
  }
  const removed = bgmFiles(prev).find((file) => file.id === id)
  if (removed) urlCache.delete(removed.id)
  let active = bgmActiveId()
  if (active === id) active = files[0].id
  await persistBgmEntry({ files, activeId: active })
}

async function clearBgm() {
  const prev = bgmEntry()
  if (!prev) return
  bgmFiles(prev).forEach((file) => urlCache.delete(file.id))
  if (Cloud.on()) await Cloud.remove(prev)
  else await deleteEntry(prev.id)
  rememberBgmTrack(BGM_FLOWERS_ID)
  await loadAll()
  applyBgm()
  startBgm()
}

function bookEntries() {
  return state.entries.filter((item) => !isBackdrop(item) && !isBgm(item) && !isArchive(item) && !isTrial(item) && !isTovou(item))
}

function toyousEntries() {
  return state.entries
    .filter(isTovou)
    .sort((a, b) => (b.createdAt || b.happenedAt || 0) - (a.createdAt || a.happenedAt || 0))
}

function quietDates() {
  return (archiveData().dates || []).slice()
}

function quietTitle(id) {
  const item = quietDates().find((row) => row.id === id)
  return item ? item.title : ""
}

function archivePad(num) {
  return num < 10 ? `0${num}` : `${num}`
}

function archiveDateLabel(value) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  return `${date.getFullYear()}-${archivePad(date.getMonth() + 1)}-${archivePad(date.getDate())}`
}

function addedAt(entry) {
  return Number(entry?.createdAt || entry?.happenedAt || 0)
}

function formatStamp(stamp) {
  const date = new Date(Number(stamp || 0))
  if (!stamp || Number.isNaN(date.getTime())) return ""
  const now = new Date()
  const hm = `${archivePad(date.getHours())}:${archivePad(date.getMinutes())}`
  const md = `${date.getMonth() + 1}月${date.getDate()}日`
  if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()) {
    return `今天 ${hm}`
  }
  if (date.getFullYear() === now.getFullYear()) return `${md} ${hm}`
  return `${date.getFullYear()}年${md} ${hm}`
}

function postedAtLabel(entry) {
  return formatStamp(entry?.happenedAt || entry?.createdAt || 0)
}

function archiveParse(value) {
  const match = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(String(value || "").trim())
    || /^(\d{4})(\d{2})(\d{2})$/.exec(String(value || "").trim())
  if (!match) return null
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

function dateInputValue(value) {
  const parsed = archiveParse(value)
  if (parsed) return archiveDateLabel(parsed)
  return ""
}

function findArchiveDate(id) {
  if (!id) return null
  return (archiveData().dates || []).find((item) => item.id === id || item.date === id) || null
}

function archiveData() {
  const entry = state.entries.find(isArchive)
  if (!entry) return { togetherSince: "", dates: [] }
  try {
    const json = String(entry.body || "").replace("<!--archive-->", "").trim()
    const data = JSON.parse(json)
    return {
      togetherSince: data.togetherSince || "",
      dates: Array.isArray(data.dates) ? data.dates : []
    }
  } catch (error) {
    return { togetherSince: "", dates: [] }
  }
}

async function saveArchive(data) {
  await persistEntry({
    id: ARCHIVE_ID,
    type: "note",
    title: "关系档案",
    body: `<!--archive-->\n${JSON.stringify({
      togetherSince: data.togetherSince || "",
      dates: data.dates || []
    })}`,
    happenedAt: Date.now(),
    createdAt: Date.now(),
    files: []
  })
  await loadAll()
}

function daysTogetherSince(since) {
  const start = archiveParse(since)
  if (!start) return null
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const diff = Math.floor((today.getTime() - start.getTime()) / 86400000)
  if (diff < 0) return 0
  return diff + 1
}

function nextQuietDate(profile) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const rows = (profile.dates || []).slice()
  const upcoming = rows.map((item) => {
    const start = archiveParse(item.date)
    if (!start) return null
    let next = item.yearly
      ? new Date(today.getFullYear(), start.getMonth(), start.getDate())
      : start
    if (item.yearly && next.getTime() < today.getTime()) {
      next = new Date(today.getFullYear() + 1, start.getMonth(), start.getDate())
    }
    if (next.getTime() < today.getTime()) return null
    const days = Math.round((next.getTime() - today.getTime()) / 86400000)
    return {
      ...item,
      dateLabel: archiveDateLabel(next),
      days,
      countdown: days === 0 ? "就是今天" : `还有 ${days} 天`
    }
  }).filter(Boolean).sort((a, b) => a.days - b.days)
  return upcoming[0] || null
}

function webElapsed(since) {
  const n = daysTogetherSince(since)
  if (n == null) return ""
  return n <= 1 ? "已经 1 天" : `已经 ${n} 天`
}

function decorateWebDate(item) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const start = archiveParse(item.date)
  const sinceDays = daysTogetherSince(item.date)
  const kind = item.kind || (item.yearly ? "anniversary" : "custom")
  let next = null
  if (start) {
    if (item.yearly) {
      next = new Date(today.getFullYear(), start.getMonth(), start.getDate())
      if (next.getTime() < today.getTime()) next = new Date(today.getFullYear() + 1, start.getMonth(), start.getDate())
    } else if (start.getTime() >= today.getTime()) {
      next = start
    }
  }
  const daysLeft = next ? Math.round((next.getTime() - today.getTime()) / 86400000) : null
  const upcoming = daysLeft != null && daysLeft >= 0
  let countdown = ""
  let hint = ""
  if (item.yearly && upcoming) {
    countdown = daysLeft === 0 ? "就是今天" : `还有 ${daysLeft} 天`
    hint = sinceDays ? webElapsed(item.date) : "每年这一天"
  } else if (upcoming) {
    countdown = daysLeft === 0 ? "就是今天" : `还有 ${daysLeft} 天`
  } else if (sinceDays) {
    countdown = webElapsed(item.date)
    hint = "从那天起"
  }
  return {
    ...item,
    kind,
    countdown,
    hint,
    daysLeft,
    sinceDays,
    dateLabel: start ? archiveDateLabel(start) : (item.date || ""),
    nextLabel: next ? archiveDateLabel(next) : (item.date || ""),
    virtual: item.id === "together"
  }
}

function memoCount(item) {
  if (!item) return null
  const sinceDays = item.sinceDays > 0 ? item.sinceDays : null
  const upcoming = item.daysLeft != null && item.daysLeft > 0
  const origin = archiveParse(item.date)
  return {
    ...item,
    today: item.daysLeft === 0,
    hasSince: sinceDays != null,
    sinceNum: sinceDays != null ? String(sinceDays) : "",
    hasUntil: upcoming,
    untilNum: upcoming ? String(item.daysLeft) : "",
    pair: sinceDays != null && (upcoming || item.daysLeft === 0),
    year: origin ? String(origin.getFullYear()) : "",
    month: origin ? `${origin.getMonth() + 1}月` : "",
    day: origin ? String(origin.getDate()) : "",
    mdLong: origin ? `${origin.getMonth() + 1}月${origin.getDate()}日` : (item.dateLabel || ""),
    sortTs: origin ? origin.getTime() : Number.MAX_SAFE_INTEGER
  }
}

function compareMemoDate(a, b) {
  const diff = (a.sortTs || 0) - (b.sortTs || 0)
  if (diff) return diff
  return String(a.title || "").localeCompare(String(b.title || ""), "zh")
}

function markYearStarts(list) {
  let last = ""
  return list.map((item) => {
    const yearStart = !!(item.year && item.year !== last)
    last = item.year || last
    return { ...item, yearStart }
  })
}

function memoNodeHtml(item, writable) {
  const year = item.yearStart
    ? `<div class="year-mark"><span>${escapeHtml(item.year)}</span></div>`
    : ""
  const tag = item.today
    ? `<span class="node-ribbon">今天</span>`
    : item.yearly
      ? `<span class="node-tag">每年</span>`
      : ""
  return `${year}
    <article class="node ${item.today ? "is-today" : ""} ${item.id === state.editDateId ? "is-editing" : ""}">
      <div class="node-mark"><i class="node-dot"></i></div>
      <div class="node-card">
        <i class="node-corner tl" aria-hidden="true"></i>
        <i class="node-corner br" aria-hidden="true"></i>
        <div class="node-seal">
          <span class="node-spark">✦</span>
          <span class="node-mo">${escapeHtml(item.month || "")}</span>
          <span class="node-da-wrap"><span class="node-da">${escapeHtml(item.day || "")}</span></span>
          <span class="node-spark">✦</span>
        </div>
        <div class="node-body">
          <div class="node-title-row">
            <p class="node-title">${escapeHtml(item.title || "纪念日")}</p>
            ${tag}
          </div>
          <div class="node-rule" aria-hidden="true"></div>
          ${memoCountHtml(item)}
          ${writable && !item.virtual ? `<div class="node-actions">
            <button class="link quiet" data-act="edit-date" data-id="${escapeHtml(item.id || item.date)}" type="button">改</button>
            <button class="link quiet" data-act="remove-date" data-id="${escapeHtml(item.id || item.date)}" type="button">去掉</button>
          </div>` : ""}
        </div>
      </div>
    </article>`
}

function webDateBoard(profile) {
  const rows = markYearStarts(quietDates().map(decorateWebDate).map(memoCount).filter(Boolean).sort(compareMemoDate))
  return {
    togetherSince: profile.togetherSince || "",
    togetherDays: daysTogetherSince(profile.togetherSince),
    togetherLabel: webElapsed(profile.togetherSince),
    dates: rows
  }
}

function yearbookOf(year) {
  const target = Number(year) || new Date().getFullYear()
  const list = bookEntries()
    .filter((entry) => new Date(entry.happenedAt || Date.now()).getFullYear() === target)
    .sort((a, b) => (a.happenedAt || 0) - (b.happenedAt || 0))
  const months = []
  const index = {}
  for (const entry of list) {
    const date = new Date(entry.happenedAt || Date.now())
    const key = `${date.getFullYear()}-${archivePad(date.getMonth() + 1)}`
    if (!index[key]) {
      index[key] = {
        key,
        label: `${date.getFullYear()}年${date.getMonth() + 1}月`,
        stories: []
      }
      months.push(index[key])
    }
    index[key].stories.push(entry)
  }
  const cover = list.map((entry) => mediaFiles(entry)[0]).find(Boolean)
  const letters = list.filter((entry) => entry.type === "letter")
  const chats = list.filter((entry) => entry.type === "chat")
  const notes = list.filter((entry) => entry.type === "note")
  const photos = list.filter((entry) => entry.type === "photo" || entry.type === "video")
  return {
    year: target,
    yearLabel: `${target}年`,
    coverUrl: cover ? fileUrl(cover) : "",
    months,
    letters,
    chats,
    notes,
    stats: {
      photoCount: photos.length,
      chatCount: chats.length,
      letterCount: letters.length,
      noteCount: notes.length,
      monthCount: months.length
    }
  }
}

function yearbookYears() {
  const years = {}
  bookEntries().forEach((entry) => {
    years[new Date(entry.happenedAt || Date.now()).getFullYear()] = true
  })
  const list = Object.keys(years).map(Number).sort((a, b) => b - a)
  return list.length ? list : [new Date().getFullYear()]
}

function mediaFiles(entry) {
  return (entry.files || []).filter((file) => file.mime.startsWith("image/") || file.mime.startsWith("video/"))
}

function entryYear(entry) {
  return new Date(entry.happenedAt || Date.now()).getFullYear()
}

function dayKey(ts) {
  const d = new Date(ts || Date.now())
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

function latestBookYear() {
  const first = usYearGroups(bookEntries())[0]
  return first && first.year
}

function isYearOpen(year) {
  if (Object.prototype.hasOwnProperty.call(state.openYears, year)) return !!state.openYears[year]
  return year === latestBookYear()
}

function groupByYear(cards) {
  const years = []
  for (const card of cards) {
    const last = years[years.length - 1]
    if (!last || last.year !== card.year) years.push({ year: card.year, items: [card] })
    else last.items.push(card)
  }
  return years
}

function usYearGroups(list) {
  const days = list.map((entry) => ({
    key: entry.id,
    at: entry.createdAt || entry.happenedAt,
    entries: [entry]
  }))
  const years = []
  for (const day of days) {
    const year = new Date(day.at).getFullYear()
    let block = years[years.length - 1]
    if (!block || block.year !== year) {
      block = { year, seasons: [] }
      years.push(block)
    }
    const key = seasonKey(day.at)
    let season = block.seasons[block.seasons.length - 1]
    if (!season || season.key !== key) {
      season = { key, label: seasonLabel(day.at), days: [] }
      block.seasons.push(season)
    }
    season.days.push(day)
  }
  return years
}

function dayMedia(day) {
  return day.entries.flatMap((entry) => mediaFiles(entry).map((file) => ({ entry, file })))
}

function ownTitle(entry) {
  if (entry.title && entry.title !== kindLabel(entry.type)) return String(entry.title).trim()
  return ""
}

function prettyTitle(entry) {
  const line = String(entry.body || "").split("\n").find((item) => item.trim())
  const text = ownTitle(entry) || (line ? line.trim() : "")
  if (text.length > TITLE_MAX) return `${text.slice(0, TITLE_MAX)}…`
  return text
}

function bindLookSwipe(onStep) {
  const stage = $("look-stage")
  if (!stage) return
  let startX = 0
  stage.addEventListener("touchstart", (event) => {
    startX = event.changedTouches[0].clientX
  }, { passive: true })
  stage.addEventListener("touchend", (event) => {
    const dx = event.changedTouches[0].clientX - startX
    if (dx > 50) onStep(-1)
    if (dx < -50) onStep(1)
  })
}

function coverPhoto() {
  const list = bookEntries()
  for (const entry of list) {
    const photo = (entry.files || []).find((file) => file.mime.startsWith("image/"))
    if (photo) return photo
  }
  return null
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function isLongBody(text) {
  const value = String(text || "")
  if (!value) return false
  return value.length > 180 || value.split("\n").length > 6
}

function foldedTextHtml(id, text, className) {
  const raw = String(text || "")
  if (!raw) return ""
  const long = isLongBody(raw)
  const open = !!state.foldOpen[id]
  return `<div class="fold-block">
    <p class="${className} is-foldable${long && !open ? " is-clamp" : ""}">${escapeHtml(raw)}</p>
    ${long ? `<button class="fold-btn" data-act="toggle-fold" data-id="${escapeHtml(id)}" type="button">${open ? "收起" : "展开"}</button>` : ""}
  </div>`
}

function applyFoldToggle(event) {
  const btn = event.target.closest("[data-act='toggle-fold']")
  if (!btn) return false
  const id = btn.dataset.id
  state.foldOpen[id] = !state.foldOpen[id]
  const open = !!state.foldOpen[id]
  const foldEntry = state.entries.find((item) => item.id === id)
  if (open && foldEntry && isTovou(foldEntry)) logVisit("letter", `展开想你「${visitNameOf(foldEntry)}」`)
  const block = btn.closest(".fold-block")
  block?.querySelector(".is-foldable")?.classList.toggle("is-clamp", !open)
  btn.textContent = open ? "收起" : "展开"
  return true
}

function toDatetimeLocal(ts) {
  const d = new Date(ts || Date.now())
  const p = (n) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

async function filesFromInput(list, opts = {}) {
  const out = []
  for (const file of Array.from(list || [])) {
    const item = {
      id: uid("f"),
      name: file.name,
      mime: file.type || "application/octet-stream",
      blob: file
    }
    // 原图原样上传；另外生成一张小缩略图，给墙和小格子用
    if (opts.thumbs) {
      const thumb = await makeThumbBlob(file)
      if (thumb) item.thumbBlob = thumb
    }
    out.push(item)
  }
  return out
}

function stashForm() {
  if ($("f-title")) state.draftTitle = $("f-title").value.slice(0, TITLE_MAX)
  if ($("f-when")) state.draftWhen = $("f-when").value || ""
  if ($("t-when")) state.draftWhen = $("t-when").value || ""
  if ($("f-body")) state.draftBody = $("f-body").value || ""
  if ($("t-body")) state.draftBody = $("t-body").value || ""
  if ($("t-title")) state.draftToyouTitle = $("t-title").value.slice(0, TITLE_MAX)
}

function clearDraft() {
  (state.draftUrls || []).forEach((url) => URL.revokeObjectURL(url))
  state.draftFiles = []
  state.draftUrls = []
  state.draftTitle = ""
  state.draftWhen = ""
  state.draftBody = ""
  state.draftDateId = ""
  state.editTovouId = ""
  state.draftToyouTitle = ""
  state.editComposeId = ""
  state.keptFiles = []
}

function addDraftFiles(list, max) {
  Array.from(list || []).forEach((file) => {
    if (max != null && state.draftFiles.length >= max) return
    const exists = state.draftFiles.some((item) => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)
    if (exists) return
    state.draftFiles.push(file)
    state.draftUrls.push(URL.createObjectURL(file))
  })
}

function momentThumb(file, url) {
  const mime = file.mime || file.type || ""
  if (mime.startsWith("video/")) return `<video src="${url}" muted playsinline></video>`
  return `<img src="${url}" alt="" />`
}

function momentGridHtml(options = {}) {
  const inputId = options.inputId || "t-files"
  const accept = options.accept || "image/*"
  const max = options.max == null ? 9 : options.max
  const kept = state.keptFiles || []
  const cells = kept.map((file, i) => `
    <div class="moment-cell">
      ${thumbSrc(file) ? `<img src="${escapeHtml(thumbSrc(file))}" alt="" />` : momentThumb(file, fileUrl(file))}
      <button type="button" data-act="remove-kept" data-i="${i}" aria-label="去掉">×</button>
    </div>
  `)
  state.draftFiles.slice(0, Math.max(0, max - kept.length)).forEach((file, i) => {
    cells.push(`
      <div class="moment-cell">
        ${momentThumb(file, state.draftUrls[i])}
        <button type="button" data-draft-remove="${i}" aria-label="去掉">×</button>
      </div>
    `)
  })
  if (kept.length + state.draftFiles.length < max) {
    cells.push(`<label class="moment-cell add" aria-label="添加照片">+<input id="${inputId}" type="file" accept="${accept}" multiple /></label>`)
  }
  return `<div class="moment-grid">${cells.join("")}</div>`
}

function toyouPhotosHtml(entry) {
  const photos = mediaFiles(entry).filter((file) => file.mime.startsWith("image/")).slice(0, 9)
  if (!photos.length) return ""
  const cls = photos.length === 1 ? "moment-grid is-feed is-one" : photos.length === 2 ? "moment-grid is-feed is-two" : "moment-grid is-feed"
  return `<div class="${cls}">${photos.map((file, i) => `<div class="moment-cell is-open" data-act="peek-toyou" data-id="${escapeHtml(entry.id)}" data-i="${i}"><img src="${escapeHtml(thumbSrc(file) || fileUrl(file))}" ${thumbSrc(file) ? `data-full="${escapeHtml(fileUrl(file))}" onerror="imgFail(this)"` : ""} alt="" loading="lazy" decoding="async" /></div>`).join("")}</div>`
}

function removeDraft(index) {
  const url = state.draftUrls[index]
  if (url) URL.revokeObjectURL(url)
  state.draftFiles.splice(index, 1)
  state.draftUrls.splice(index, 1)
}

function draftThumb(file, url) {
  if (file.type.startsWith("image/")) return `<img src="${url}" alt="" />`
  if (file.type.startsWith("video/")) return `<video src="${url}" muted playsinline></video>`
  return `<span class="draft-doc">${escapeHtml(file.name)}</span>`
}

function draftPreviewHtml(emptyText) {
  if (!state.draftFiles.length) {
    return `<p id="f-picked" class="muted">${emptyText}</p>`
  }
  return `<div id="f-picked" class="draft-row">
    ${state.draftFiles.map((file, i) => `
      <span class="draft-item">
        ${draftThumb(file, state.draftUrls[i])}
        <button type="button" data-draft-remove="${i}" aria-label="去掉">×</button>
      </span>
    `).join("")}
    <p class="muted">${state.draftFiles.length} 份，会收成一组</p>
  </div>`
}

function render(keepDraft) {
  window.clearInterval(albumWander)
  albumWander = 0
  if (!keepDraft) stashForm()
  applyBackdrop()
  applyBgm()
  const titles = {
    door: ["贺紫钦", "从第一张照片起"],
    us: ["我们", "从你递来的第一张照片起"],
    add: ["写下", "把那天再放进来"],
    dates: ["纪念", "见面多久，下一次还有几天"],
    toyou: ["想你", "想对他说、还没说出口的话"],
    year: ["这一年我们", "把走过的日子收成一册"]
  }
  if (state.tab === "her") state.tab = "us"
  if (!canWrite() && state.tab === "add") state.tab = "us"
  $("app")?.classList.add("is-book")
  $("app")?.classList.toggle("is-remember", state.tab === "us")
  $("app")?.classList.toggle("is-memo", state.tab === "us" && state.archive === "dates")
  document.body.classList.toggle("is-memo", state.tab === "us" && state.archive === "dates")
  document.body.classList.toggle("is-view", !canWrite())
  const addTab = document.querySelector('.tab[data-tab="add"]')
  if (addTab) addTab.hidden = !canWrite()
  document.body.classList.toggle("is-tale", state.tab === "us" && (state.tale.phase === "intro" || state.tale.phase === "play"))
  document.querySelectorAll(".tab").forEach((btn) => {
    const key = btn.dataset.tab
    let on = false
    if (key === "add") on = state.tab === "add"
    else if (key === "dates") on = state.tab === "us" && state.archive === "dates"
    else if (key === "toyou") on = state.tab === "us" && state.archive === "toyou"
    else if (key === "us") on = state.tab === "us" && state.archive !== "dates" && state.archive !== "toyou"
    btn.classList.toggle("on", on)
  })
  const titleKey = state.tab === "us" && titles[state.archive] ? state.archive : state.tab
  $("page-title").textContent = titles[titleKey][0]
  $("page-sub").textContent = titles[titleKey][1]
  if (state.tab === "add") renderAdd()
  else if (state.tab === "us") renderUs()
  else renderDoor()
  const main = $("main")
  if (main) {
    const telling = state.tab === "us" && (state.tale.phase === "intro" || state.tale.phase === "play")
    main.dataset.enter = telling ? "tale" : state.tab === "add" ? "write" : state.tab === "door" ? "door" : "book"
  }
}

function doorHtml(who, name, line) {
  const photo = coverPhoto()
  return `<button class="door ${photo ? "has-film" : ""}" data-tab="${who}" type="button">
    ${photo ? `<i class="door-film"><img src="${escapeHtml(thumbSrc(photo) || fileUrl(photo))}" ${thumbSrc(photo) ? `data-full="${escapeHtml(fileUrl(photo))}" onerror="imgFail(this)"` : ""} alt="" /></i>` : ""}
    <span class="door-copy">
      <strong>${name}</strong>
      <em>${line}</em>
    </span>
  </button>`
}

function renderDoor() {
  $("main").innerHTML = `
    <section class="cover">
      <div class="cover-title">
        <p class="cover-mark">写给贺紫钦</p>
        <h2 class="cover-name">贺紫钦</h2>
        <div class="flourish" aria-hidden="true"><span></span></div>
        <p class="cover-line">花也买过，信也写过。其实很舍不得。</p>
        <button class="link quiet" data-act="relock" type="button">换口令</button>
      </div>
    </section>
    <div class="doors single">
      <button class="door door-show" data-act="play-show" type="button">
        <span class="door-copy">
          <strong>放映</strong>
          <em>把我们放成一部短片，配上音乐</em>
        </span>
      </button>
      ${window.Show && Show.canRecord && Show.canRecord() ? `<button class="link quiet rec-link" data-act="record-show" type="button">保存成视频（电脑浏览器）</button>` : ""}
      ${lastShowVersion ? `<a class="link quiet rec-link" data-act="dl-show" href="${escapeHtml(lastShowVersion.url)}" download="${escapeHtml(lastShowVersion.name || "放映.mp4")}">下载刚才看的那一遍${lastShowVersion.mb ? `（约 ${lastShowVersion.mb} MB）` : ""}</a>` : ""}
      ${doorHtml("us", "看我们", "第一张照片，到如今")}
    </div>
  `
}

function yearFold(year, count, unit) {
  const open = isYearOpen(year)
  return `<button class="year-fold ${open ? "on" : ""}" data-year="${year}" type="button">
    <b>${cnYear(year)}</b>
    <span>${count}${unit}</span>
  </button>`
}

function thumbMedia(file, count) {
  if (!file) return `<span class="thumb-empty">字</span>`
  const video = file.mime.startsWith("video/")
  const small = thumbSrc(file)
  const full = fileUrl(file)
  // 有缩略图就只用缩略图；缩略图打不开时自动退回原图
  const img = (src, fallback) => `<img data-src="${escapeHtml(src)}" ${fallback ? `data-full="${escapeHtml(fallback)}" onerror="imgFail(this)"` : ""} alt="" decoding="async" />`
  let media
  if (small) media = `${img(small, full)}${video ? `<i class="play-dot" aria-hidden="true"></i>` : ""}`
  else if (video) media = `<video src="${full}" muted playsinline preload="metadata"></video><i class="play-dot" aria-hidden="true"></i>`
  else media = img(full, "")
  return `<span class="thumb ${count > 1 ? "is-set" : ""}">
    ${media}
    ${count > 1 ? `<i class="thumb-count">${count}</i>` : ""}
  </span>`
}

function splitRows(items, rows) {
  const out = Array.from({ length: rows }, () => [])
  if (!items.length) return out
  items.forEach((item, i) => out[i % rows].push(item))
  out.forEach((row, i) => {
    if (!row.length) row.push(items[i % items.length])
  })
  return out
}

function allUsDays() {
  const list = bookEntries().slice().sort((a, b) => addedAt(b) - addedAt(a))
  return usYearGroups(list).flatMap((block) => block.seasons.flatMap((season) => season.days))
}

function wallSampleDays(days) {
  return days.slice(0, Math.min(12, days.length))
}

function albumTileHtml(day, opts = {}) {
  const media = dayMedia(day)
  const title = prettyTitle(day.entries[0] || {})
  const featured = !!opts.featured
  return `<button class="album-tile${featured ? " is-featured" : ""}${opts.fresh ? " is-fresh" : ""}${opts.recent ? " is-recent" : ""}" data-day="${day.key}" type="button">
    ${thumbMedia(media[0] && media[0].file, media.length)}
    ${featured && title ? `<span class="album-cap">${escapeHtml(title)}</span>` : ""}
    ${opts.fresh ? `<i class="album-fresh">新</i>` : ""}
  </button>`
}

function albumIndexHtml(days) {
  if (!days.length) return ""
  const cols = FRESH_ROW_SIZE
  const fresh = days.slice(0, cols)
  const rest = days.slice(cols)
  return `<div class="album-index" data-album>
    <div class="album-grid album-new">${fresh.map((day, i) => albumTileHtml(day, {
      featured: true,
      fresh: i === 0
    })).join("")}</div>
    ${rest.length ? `<div class="album-grid album-rest">${rest.map((day) => albumTileHtml(day)).join("")}</div>` : ""}
  </div>`
}

const FRESH_ROW_SIZE = 4

function wallRows(items, rows, leadSize) {
  const perRow = Math.max(1, leadSize || FRESH_ROW_SIZE)
  const chunks = []
  for (let i = 0; i < items.length; i += perRow) chunks.push(items.slice(i, i + perRow))
  if (!chunks.length) return []
  if (chunks.length <= rows) return chunks.map((row, i) => ({ row, fresh: i === 0 }))
  const head = chunks.slice(0, rows - 1)
  const tail = chunks.slice(rows - 1).flat()
  return [...head, tail].map((row, i) => ({ row, fresh: i === 0 }))
}

function wallHtml(items, htmlFn, rows = 3, leadSize = 0) {
  if (!items.length) return ""
  return `<div class="wall" data-wall>
    ${wallRows(items, rows, leadSize).map(({ row, fresh }, i) => {
      const inner = row.map((item, j) => htmlFn(item, { fresh: fresh && j === 0 })).join("")
      return `<div class="track${fresh ? " is-fresh-row" : ""}" data-track data-dir="${i % 2 ? 1 : -1}" data-speed="${20 + (i % 3) * 6}">
        <div class="track-set">${inner}</div>
        <div class="track-set" aria-hidden="true">${inner}</div>
      </div>`
    }).join("")}
  </div>`
}

function taleDone(book) {
  return sessionStorage.getItem(`om_tale_${book}`) === "1"
}

function markTaleDone(book) {
  if (book) sessionStorage.setItem(`om_tale_${book}`, "1")
}

function taleExcerpt(text) {
  const raw = String(text || "").trim()
  if (raw.length <= 80) return raw
  return `${raw.slice(0, 78)}…`
}

function shuffleList(list) {
  const out = list.slice()
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const hold = out[i]
    out[i] = out[j]
    out[j] = hold
  }
  return out
}

function taleScenes() {
  const days = usYearGroups(bookEntries())
    .flatMap((block) => block.seasons.flatMap((season) => season.days))
    .filter((day) => dayMedia(day).length)
  if (!days.length) return []
  const want = Math.min(days.length, 8 + Math.floor(Math.random() * 5))
  return shuffleList(days).slice(0, want).map((day) => {
    const media = dayMedia(day)
    const titled = day.entries.find((item) => prettyTitle(item)) || day.entries[0]
    const body = day.entries.map((item) => item.body).find((item) => item && item.trim()) || ""
    return {
      title: prettyTitle(titled),
      body: taleExcerpt(body),
      file: media[Math.floor(Math.random() * media.length)].file,
      day: day.key
    }
  })
}

function stopTaleTimer() {
  window.clearTimeout(taleWait)
  taleWait = 0
}

function beginTale(book, replay) {
  const scenes = taleScenes(book)
  if (!scenes.length || prefersQuietMotion()) {
    state.tale = { book, phase: "wall", index: 0, scenes: [] }
    if (scenes.length) markTaleDone(book)
    return
  }
  if (!replay && taleDone(book)) {
    state.tale = { book, phase: "wall", index: 0, scenes }
    return
  }
  state.tale = { book, phase: "intro", index: 0, scenes }
}

function finishTale() {
  stopTaleTimer()
  const book = state.tale.book || "us"
  markTaleDone(book)
  state.tale = { book, phase: "wall", index: 0, scenes: state.tale.scenes || [] }
  render()
}

function taleGo() {
  stopTaleTimer()
  if (!state.tale.scenes.length) return finishTale()
  state.tale.phase = "play"
  state.tale.index = 0
  render()
}

function taleHold(scene) {
  const n = String(scene?.body || "").length
  return Math.min(6200, Math.max(3800, 3000 + n * 22))
}

function taleMediaHtml(scene) {
  const video = scene.file && scene.file.mime.startsWith("video/")
  const drift = state.tale.index % 2 ? "drift-b" : "drift-a"
  if (video) return `<video class="tale-media incoming" src="${fileUrl(scene.file)}" muted playsinline autoplay></video>`
  return `<img class="tale-media incoming ${drift}" src="${fileUrl(scene.file)}" alt="" />`
}

function looksLikeDayLabel(text) {
  return /^[正一二三四五六七八九十冬]+月\s*\d{1,2}日$/.test(String(text || "").trim())
}

function taleWordsHtml(scene) {
  const title = looksLikeDayLabel(scene.title) ? "" : scene.title
  const body = String(scene.body || "").split("\n").filter((line) => !looksLikeDayLabel(line)).join("\n").trim()
  return `
    ${title ? `<h2>${escapeHtml(title)}</h2>` : ""}
    ${body ? `<p>${escapeHtml(body)}</p>` : ""}
  `
}

function paintTaleStage() {
  $("main").innerHTML = `
    <section class="tale tale-play">
      <div class="tale-stage" data-act="tale-next">
        <div class="tale-film" id="tale-film"></div>
        <div class="tale-veil"></div>
        <div class="tale-words" id="tale-words"></div>
        <i class="tale-bar" id="tale-bar"></i>
        <div class="tale-dots" id="tale-dots"></div>
        <button class="link quiet tale-skip" data-act="skip-tale" type="button">自己翻</button>
      </div>
    </section>
  `
}

function showTaleScene() {
  const tale = state.tale
  const scene = tale.scenes[tale.index]
  if (!scene) return finishTale()
  if (!$("tale-film")) paintTaleStage()
  const film = $("tale-film")
  const words = $("tale-words")
  const bar = $("tale-bar")
  const dots = $("tale-dots")
  film.querySelectorAll(".tale-media").forEach((el) => {
    el.classList.remove("live", "incoming")
    el.classList.add("leaving")
  })
  film.insertAdjacentHTML("beforeend", taleMediaHtml(scene))
  const incoming = film.querySelector(".tale-media.incoming")
  window.requestAnimationFrame(() => {
    incoming?.classList.add("live")
    incoming?.classList.remove("incoming")
  })
  window.setTimeout(() => {
    film.querySelectorAll(".tale-media.leaving").forEach((el) => el.remove())
  }, 1200)
  if (words) {
    words.classList.remove("is-on")
    words.innerHTML = taleWordsHtml(scene)
    window.requestAnimationFrame(() => words.classList.add("is-on"))
  }
  if (dots) {
    dots.innerHTML = tale.scenes.map((_, i) => `<i class="${i === tale.index ? "on" : ""}"></i>`).join("")
  }
  const hold = taleHold(scene)
  if (bar) {
    bar.classList.remove("run")
    bar.style.setProperty("--tale-hold", `${hold}ms`)
    void bar.offsetWidth
    bar.classList.add("run")
  }
  const video = incoming && incoming.tagName === "VIDEO"
  if (video) {
    incoming.addEventListener("ended", () => {
      if (state.tale.phase === "play") taleNext()
    }, { once: true })
    scheduleTale(7000, taleNext)
    return
  }
  scheduleTale(hold, taleNext)
}

function taleNext() {
  stopTaleTimer()
  if (state.tale.phase !== "play") return
  const words = $("tale-words")
  if (words) words.classList.remove("is-on")
  window.setTimeout(() => {
    if (state.tale.phase !== "play") return
    if (state.tale.index >= state.tale.scenes.length - 1) return finishTale()
    state.tale.index += 1
    showTaleScene()
  }, 420)
}

function scheduleTale(ms, fn) {
  stopTaleTimer()
  if (prefersQuietMotion()) return fn()
  taleWait = window.setTimeout(fn, ms)
}

function typeText(el, text, done) {
  if (!el) return done && done()
  el.textContent = ""
  el.classList.add("is-typing")
  let i = 0
  const step = () => {
    if (state.tale.phase !== "intro") return
    i += 1
    el.textContent = text.slice(0, i)
    if (i >= text.length) {
      el.classList.remove("is-typing")
      return done && done()
    }
    window.setTimeout(step, 52)
  }
  step()
}

const INTRO_LETTERS = [
  {
    first: "其实很爱",
    second: "从你把第一张照片递过来的那一日起，花开过，信写过，上海的风也吹过你的衣角。紫色戴在你手上，墙纸还是你。有过退票，有过沉默，分别的时候，还是说不完那句不舍。",
    third: "你下厨的那天，日子忽然变得很轻。伴手礼你买得很开心，我却在旁边悄悄吃醋。先看这几页，再让整本册子自己往前流。"
  },
  {
    first: "爱是慢慢叠起来的",
    second: "不是一声惊雷。是你第一次把样子给我看，是花热着递到手里，是信上那一笔一画。后来你来上海，风从衣角里进来，我才知道，原来想见一个人，可以这样真。",
    third: "紫色很衬你。墙纸也是你。把这些轻轻翻开，像又把你拥近一点。"
  },
  {
    first: "我把心口留给你",
    second: "表白那天的花还在。第一次走进你的地盘，晚上还是迷了路。后来有过退票，有过你把我按进沉默里。可我回头看，路上仍全是你。",
    third: "分别的时候说不完不舍。先看几页我们走过的，剩下的爱，都在后面等你。"
  },
  {
    first: "你一来，日子就亮了",
    second: "手写信是一字一句的真心。表是我挑的紫色，总觉得戴在你腕上，整条街都会软下来。你在我身边的时候，连墙纸都想跟着你呼吸。",
    third: "小九会撒娇，你会下厨。糖醋排骨还热着，我已经觉得，和你过的每一天都值得留下来。"
  },
  {
    first: "想你的时候，花还在开",
    second: "从第一束花，到官宣那张图，到你为远行准备的衣服。我看着你，像看着一场不肯结束的春天。吵过，也拉黑过，可爱情总在下一页把我领回来。",
    third: "今晚先随机翻几页。不是全部，是又一次，把你放在心口最亮的地方。"
  },
  {
    first: "原来爱情是这样的",
    second: "给你系过鞋带，也偷偷拍过你。你买伴手礼买得很开心，我却在旁边酸着。不是小气，是舍不得你的目光分给别的东西太久。",
    third: "请你慢慢看。这些页里，每一句都在说：贺紫钦，我很爱你。"
  },
  {
    first: "千山万水，还是你",
    second: "朋友轻轻一引，你便站到了眼前。年里见过，其后隔着山和水，话却夜夜能到。等你来上海的那一天，飞机延误了好久，我在下面等，心比风还急。",
    third: "现在把随机抽到的几页交给你。看完，整面墙都是我们。"
  }
]

const WALL_LINES = [
  "从你递来的第一张照片起，花也买过，信也写过。分别的时候，还是说不完那句不舍。",
  "紫色戴在你手上，墙纸还是你。爱情大概就是这样，把一个人慢慢过成了日子。",
  "表白那天的花还在。后来有过退票，有过沉默，可我回头看，路上仍全是你。",
  "你来上海的风，吹过衣角。我想见你的心，比那一阵风更急，也更软。",
  "你下厨的那天，糖醋排骨还热着。我才懂，和你过的每一天，都值得留下来。",
  "伴手礼你买得很开心，我却在旁边悄悄吃醋。不是小气，是舍不得你看别处太久。",
  "手信是一字一句的真心。千山万水走过来，站在这面墙前的，还是我们。",
  "其实很爱。不是一声惊雷，是这些页里，一次又一次把你放回心口。"
]

function pickWallLine() {
  const last = Number(sessionStorage.getItem("om_wall_n"))
  let i = Math.floor(Math.random() * WALL_LINES.length)
  if (WALL_LINES.length > 1 && i === last) i = (i + 1) % WALL_LINES.length
  sessionStorage.setItem("om_wall_n", String(i))
  return WALL_LINES[i]
}

function pickIntroLetter() {
  const last = Number(sessionStorage.getItem("om_intro_n"))
  let i = Math.floor(Math.random() * INTRO_LETTERS.length)
  if (INTRO_LETTERS.length > 1 && i === last) i = (i + 1) % INTRO_LETTERS.length
  sessionStorage.setItem("om_intro_n", String(i))
  return INTRO_LETTERS[i]
}

function playIntroWords() {
  const line = $("tale-line")
  const guide = $("tale-guide")
  const last = $("tale-guide-b")
  const { first, second, third } = pickIntroLetter()
  if (prefersQuietMotion()) {
    if (line) line.textContent = first
    if (guide) guide.textContent = second
    if (last) last.textContent = third
    scheduleTale(3200, taleGo)
    return
  }
  typeText(line, first, () => {
    window.setTimeout(() => {
      typeText(guide, second, () => {
        window.setTimeout(() => {
          typeText(last, third, () => scheduleTale(2000, taleGo))
        }, 480)
      })
    }, 380)
  })
}

function renderTale() {
  const tale = state.tale
  if (tale.phase === "intro") {
    $("main").innerHTML = `
      <section class="tale tale-intro">
        <p class="cover-mark tale-fade">先看我们</p>
        <h2 class="cover-name tale-fade late">我们</h2>
        <div class="flourish tale-fade late" aria-hidden="true"><span></span></div>
        <div class="tale-letter">
          <p class="cover-line tale-type" id="tale-line"></p>
          <p class="tale-guide tale-type" id="tale-guide"></p>
          <p class="tale-guide tale-type soft" id="tale-guide-b"></p>
        </div>
      </section>
    `
    playIntroWords()
    return
  }
  showTaleScene()
}

function capsuleHtml(day, opts = {}) {
  const media = dayMedia(day)
  const letter = media.length === 0
  const cover = media[0]
  return `<button class="capsule ${letter ? "is-letter" : ""}${opts.fresh ? " is-fresh" : ""}" data-day="${day.key}" type="button">
    <span class="film">
      ${thumbMedia(cover && cover.file, media.length)}
      <span class="film-cap"><i>${escapeHtml(prettyTitle(day.entries[0]) || "")}</i></span>
    </span>
  </button>`
}

function findDay(key) {
  return usYearGroups(bookEntries())
    .flatMap((block) => block.seasons.flatMap((season) => season.days))
    .find((item) => item.key === key)
}

function albumWords(entries) {
  const blocks = (entries || []).map((entry) => {
    const title = ownTitle(entry)
    const heading = title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX)}…` : title
    const body = entry.body
    if (!heading && !body) return ""
    return `<section class="sheet-letter">
      ${heading ? `<h3>${escapeHtml(heading)}</h3>` : ""}
      ${body ? foldedTextHtml(entry.id, body, "sheet-letter-p") : ""}
    </section>`
  }).join("")
  return blocks
}

function editTitleValue(entry) {
  return ownTitle(entry)
}

function sheetEditHtml() {
  const entries = state.sheetEntries || []
  if (!entries.length) return `<p class="muted">这一页还没有可以改的字。</p>`
  return `
    <div class="sheet-edit">
      <p class="muted">只改字，照片还在原来的地方。</p>
      ${entries.map((entry, i) => `
        <section class="sheet-letter">
          ${entries.length > 1 ? `<p class="sheet-date">第${CN_NUM[i + 1] || (i + 1)}段</p>` : ""}
          <input class="input" data-edit-title="${entry.id}" maxlength="${TITLE_MAX}" placeholder="${titlePlaceholder(entry.type)}" value="${escapeHtml(editTitleValue(entry).slice(0, TITLE_MAX))}" />
          <textarea data-edit-body="${entry.id}" maxlength="${BODY_MAX}" placeholder="${entry.type === "letter" ? "想在信旁边写一句也可以。" : "写给这一组的话，点开会显示在右边。"}">${escapeHtml(entry.body || "")}</textarea>
        </section>
      `).join("")}
      <div class="row-btns">
        <button class="btn plain" data-act="cancel-edit" type="button">不改了</button>
        <button class="btn primary" data-act="save-edit" type="button">改好了</button>
      </div>
    </div>
  `
}

function beginSheetEdit() {
  const words = document.querySelector(".sheet-words")
  if (!words) return
  $("sheet-more")?.classList.add("hidden")
  words.innerHTML = sheetEditHtml()
}

function cancelSheetEdit() {
  const words = document.querySelector(".sheet-words")
  if (!words) return
  const entries = state.sheetEntries || []
  words.innerHTML = `${albumWords(entries)}${entries.map((entry) => fileDocs(entry.files)).join("")}`
}

async function saveSheetEdit() {
  const entries = state.sheetEntries || []
  if (!entries.length) return
  const btn = document.querySelector("[data-act='save-edit']")
  if (btn) {
    btn.disabled = true
    btn.textContent = "正在改…"
  }
  const ids = entries.map((entry) => entry.id)
  for (const entry of entries) {
    const titleEl = document.querySelector(`[data-edit-title="${entry.id}"]`)
    const bodyEl = document.querySelector(`[data-edit-body="${entry.id}"]`)
    if (!titleEl) continue
    const title = titleEl.value.trim().slice(0, TITLE_MAX)
    await persistEntry({
      ...entry,
      title: title || kindLabel(entry.type),
      body: (bodyEl?.value || "").trim().slice(0, BODY_MAX),
      happenedAt: entry.happenedAt,
      files: entry.files || []
    })
  }
  const viewId = state.view
  await loadAll()
  render()
  const first = state.entries.find((item) => item.id === (viewId || ids[0]))
  if (first) openEntrySheet(first.id)
}

function albumIndex() {
  const n = state.sheetGallery.length
  if (!n) return 0
  return Math.max(0, Math.min(state.slide, n - 1))
}

function albumMedia(file, className) {
  const url = fileUrl(file)
  const cls = className ? ` class="${className}"` : ""
  if (file.mime.startsWith("video/")) {
    return `<video${cls} src="${url}" muted playsinline preload="metadata"></video>`
  }
  return `<img${cls} src="${url}" alt="" />`
}

function albumStageHtml() {
  const gallery = state.sheetGallery
  if (!gallery.length) return `<p class="muted sheet-empty">这一天，只留下了字。</p>`
  const index = albumIndex()
  state.slide = index
  const tile = gallery[index]
  // 这一页里只有一个视频：直接放出来自动播放，不用再点一下
  if (gallery.length === 1 && tile.file.mime.startsWith("video/")) {
    return `
    <div class="sheet-stage" id="sheet-stage">
      <div class="sheet-pic is-video">
        <video class="sheet-video" src="${fileUrl(tile.file)}" controls playsinline autoplay preload="auto"></video>
      </div>
    </div>
  `
  }
  return `
    <div class="sheet-stage" id="sheet-stage">
      <button class="sheet-pic" data-peek="${index}" type="button">
        ${albumMedia(tile.file)}
      </button>
      ${gallery.length > 1 ? `
        <button class="sheet-nav prev" data-album-step="-1" type="button">‹</button>
        <button class="sheet-nav next" data-album-step="1" type="button">›</button>
        <div class="sheet-dots">${gallery.map((_, i) => `<i class="${i === index ? "on" : ""}"></i>`).join("")}</div>
      ` : ""}
    </div>
  `
}

// 视频和背景音乐同时播放，互不影响
function autoplaySheetVideo() {
  const video = document.querySelector("#sheet-stage video[autoplay]")
  if (!video || video.dataset.autoBound) return
  video.dataset.autoBound = "1"
  const start = video.play()
  // 手机浏览器有时不允许带声音自动播放，那就先静音播，点一下视频上的喇叭就能开声音
  if (start && start.catch) {
    start.catch(() => {
      video.muted = true
      video.play().catch(() => {})
    })
  }
}

function stepAlbum(step) {
  const n = state.sheetGallery.length
  if (n < 2) return
  state.slide = (albumIndex() + step + n) % n
  paintAlbumStage()
}

function fitAlbumMedia() {
  const stage = $("sheet-stage")
  const media = document.querySelector("#sheet-stage .sheet-pic img, #sheet-stage .sheet-pic video")
  if (!stage || !media) return
  const apply = () => {
    const w = media.naturalWidth || media.videoWidth
    const h = media.naturalHeight || media.videoHeight
    if (!w || !h) return
    stage.style.setProperty("--photo-ratio", `${w} / ${h}`)
  }
  if ((media.naturalWidth || media.videoWidth) > 0) apply()
  media.addEventListener("load", apply, { once: true })
  media.addEventListener("loadedmetadata", apply, { once: true })
}

function paintAlbumStage() {
  const host = $("sheet-photos")
  if (!host) return
  host.innerHTML = albumStageHtml()
  fitAlbumMedia()
  bindAlbumSwipe()
}

function bindAlbumSwipe() {
  const stage = $("sheet-stage")
  if (!stage) return
  let startX = 0
  let moved = false
  const start = (x) => {
    startX = x
    moved = false
  }
  const end = (x) => {
    const dx = x - startX
    if (Math.abs(dx) < 46) return
    state.albumSwiped = true
    stepAlbum(dx > 0 ? -1 : 1)
  }
  stage.addEventListener("touchstart", (event) => start(event.changedTouches[0].clientX), { passive: true })
  stage.addEventListener("touchend", (event) => end(event.changedTouches[0].clientX), { passive: true })
  stage.addEventListener("pointerdown", (event) => {
    if (event.target.closest("[data-album-step]")) return
    start(event.clientX)
  })
  stage.addEventListener("pointerup", (event) => {
    if (event.target.closest("[data-album-step]")) return
    end(event.clientX)
  })
  stage.addEventListener("pointermove", (event) => {
    if (event.buttons && Math.abs(event.clientX - startX) > 12) moved = true
  })
}

function closePeek() {
  state.peek = -1
  const peek = $("peek")
  if (!peek) return
  peek.classList.add("hidden")
  peek.innerHTML = ""
}

function stepPeek(step) {
  const n = state.sheetGallery.length
  if (n < 2 || state.peek < 0) return
  openPeek((state.peek + step + n) % n)
}

function bindPeekSwipe() {
  const peek = $("peek")
  if (!peek || peek.dataset.swipeBound) return
  peek.dataset.swipeBound = "1"
  let startX = 0
  const start = (x) => {
    startX = x
    state.albumSwiped = false
  }
  const end = (x) => {
    const dx = x - startX
    if (Math.abs(dx) < 46) return
    state.albumSwiped = true
    stepPeek(dx > 0 ? -1 : 1)
  }
  peek.addEventListener("touchstart", (event) => start(event.changedTouches[0].clientX), { passive: true })
  peek.addEventListener("touchend", (event) => end(event.changedTouches[0].clientX), { passive: true })
  peek.addEventListener("pointerdown", (event) => {
    if (event.target.closest("[data-peek-step]")) return
    start(event.clientX)
  })
  peek.addEventListener("pointerup", (event) => {
    if (event.target.closest("[data-peek-step]")) return
    end(event.clientX)
  })
}

function openPeek(index) {
  const tile = state.sheetGallery[index]
  const peek = $("peek")
  if (!tile || !peek) return
  markVisitUse("看照片")
  logVisit("photo", peekLogText(tile, index, state.sheetGallery.length))
  state.peek = index
  const file = tile.file
  const n = state.sheetGallery.length
  peek.classList.remove("hidden")
  peek.innerHTML = `
    <button class="peek-close" data-act="close-peek" type="button">合上</button>
    ${n > 1 ? `<button class="peek-nav prev" data-peek-step="-1" type="button" aria-label="上一张">‹</button>` : ""}
    ${file.mime.startsWith("video/")
      ? `<video class="peek-media" src="${fileUrl(file)}" controls playsinline autoplay></video>`
      : `<img class="peek-media" src="${fileUrl(file)}" alt="" />`}
    ${n > 1 ? `<button class="peek-nav next" data-peek-step="1" type="button" aria-label="下一张">›</button>` : ""}
    ${n > 1 ? `<p class="peek-count">${index + 1} / ${n}</p>` : ""}
  `
}

function openTovouPeek(id, index) {
  const entry = state.entries.find((item) => item.id === id)
  if (!entry) return
  const photos = mediaFiles(entry).filter((file) => file.mime.startsWith("image/") || file.mime.startsWith("video/")).slice(0, 9)
  if (!photos.length) return
  state.sheetGallery = photos.map((file) => ({ entry, file }))
  openPeek(Math.max(0, Math.min(Number(index) || 0, photos.length - 1)))
}

function closeSheet() {
  closePeek()
  const sheet = $("sheet")
  if (!sheet) return
  sheet.classList.add("hidden")
  sheet.innerHTML = ""
  document.body.classList.remove("has-sheet")
  state.view = null
  state.dayKey = ""
  state.fileId = ""
  state.slide = 0
  state.sheetGallery = []
  state.sheetEntries = []
}

function openSheet({ title, date, gallery, entries, deleteId }) {
  const sheet = $("sheet")
  if (!sheet) return
  state.sheetGallery = gallery || []
  state.sheetEntries = entries || []
  visitLive.sheetTitle = String(title || "").slice(0, 12)
  logVisit("open", `打开「${String(title || "一页").slice(0, 14)}」`)
  state.slide = 0
  state.peek = -1
  state.albumSwiped = false
  document.body.classList.add("has-sheet")
  sheet.classList.remove("hidden")
  sheet.innerHTML = `
    <div class="sheet-card">
      <div class="sheet-top">
        <div>
          ${date ? `<p class="sheet-date">${escapeHtml(date)}</p>` : ""}
          ${title ? `<h2>${escapeHtml(title)}</h2>` : ""}
        </div>
        <div class="sheet-tools">
          ${canWrite() ? `<button class="link quiet" data-act="toggle-more" type="button">···</button>` : ""}
          <button class="link quiet" data-act="close-sheet" type="button">合上</button>
        </div>
      </div>
      ${canWrite() ? `<div class="sheet-more hidden" id="sheet-more">
        <button class="link" data-act="edit-words" type="button">改几个字</button>
        <button class="link" data-act="use-backdrop" type="button">用作背景</button>
        ${deleteId ? `<button class="link danger-link" data-act="delete" data-id="${deleteId}" type="button">删去这一页</button>` : ""}
      </div>` : ""}
      <div class="sheet-split">
        <aside class="sheet-photos" id="sheet-photos">${albumStageHtml()}</aside>
        <article class="sheet-words">
          ${albumWords(entries)}
          ${entries.map((entry) => fileDocs(entry.files)).join("")}
        </article>
      </div>
    </div>
  `
  fitAlbumMedia()
  bindAlbumSwipe()
  autoplaySheetVideo()
}

function openEntrySheet(id) {
  const entry = state.entries.find((item) => item.id === id)
  if (!entry) return
  state.view = id
  state.dayKey = ""
  openSheet({
    title: prettyTitle(entry),
    date: "",
    gallery: mediaFiles(entry).map((file) => ({ entry, file })),
    entries: [entry],
    deleteId: entry.id
  })
}

function openDaySheet(key) {
  const day = findDay(key)
  if (!day) return
  state.dayKey = key
  state.view = day.entries[0]?.id || ""
  const titled = day.entries.find((item) => prettyTitle(item))
  openSheet({
    title: prettyTitle(titled || day.entries[0]),
    date: "",
    gallery: dayMedia(day),
    entries: day.entries,
    deleteId: day.entries.length === 1 ? day.entries[0].id : ""
  })
}

function renderUs() {
  if (state.archive === "album") state.archive = ""
  if (state.archive === "year") return renderYearbook()
  if (state.archive === "dates") return renderDates()
  if (state.archive === "toyou") return renderToyous()
  if (state.tale.book === "us" && (state.tale.phase === "intro" || state.tale.phase === "play")) {
    return renderTale()
  }
  const days = allUsDays()
  $("main").innerHTML = `
    <section class="book-head">
      <div class="book-head-nav">
        <button class="cover-mark" data-tab="door" type="button">封面</button>
        <h2 class="cover-name">我们</h2>
        <button class="link quiet" data-act="relock" type="button">换口令</button>
      </div>
    </section>
    ${days.length ? `<p class="cover-line wall-line">${escapeHtml(pickWallLine())}</p>${wallHtml(days, capsuleHtml, 4, FRESH_ROW_SIZE)}` : `<div class="empty"><p>从初见那一日写起，也好。</p></div>`}
  `
  bindWalls()
}

function renderYearbook() {
  const years = yearbookYears()
  const year = years.includes(state.yearbookYear) ? state.yearbookYear : years[0]
  state.yearbookYear = year
  const book = yearbookOf(year)
  const empty = book.months.length === 0
  $("main").innerHTML = `
    <section class="book-head">
      <div class="book-head-nav">
        <button class="cover-mark" data-act="close-archive" type="button">回到我们</button>
        <h2 class="cover-name">这一年我们</h2>
        <span></span>
      </div>
    </section>
    ${years.length > 1 ? `<div class="archive-row">${years.map((item) => `<button class="archive-chip ${item === year ? "on" : ""}" data-act="yearbook-year" data-year="${item}" type="button">${item}年</button>`).join("")}</div>` : ""}
    ${empty ? `<div class="empty"><p>这一年还是空白。写下几页，就能翻开。</p></div>` : `
      ${book.coverUrl ? `<img class="year-cover" src="${book.coverUrl}" alt="" />` : ""}
      <p class="cover-line">${escapeHtml(book.yearLabel)} · ${book.stats.photoCount} 组影像 · ${book.stats.letterCount} 封信 · ${book.stats.chatCount} 段对话</p>
      ${book.months.map((month) => `
        <section class="year-month">
          <h3>${escapeHtml(month.label)}</h3>
          ${month.stories.map((entry) => `<p><b>${escapeHtml(kindLabel(entry.type))}</b> ${escapeHtml(prettyTitle(entry) || "")}${entry.body ? ` · ${escapeHtml(String(entry.body).replace(/\s+/g, " ").slice(0, 48))}` : ""}</p>`).join("")}
        </section>
      `).join("")}
    `}
  `
}

function memoCountHtml(item, mode) {
  if (!item) return `<p class="memo-today is-muted">还没有下次</p>`
  if (mode === "until") {
    if (item.today) return `<p class="memo-today">就是今天</p>`
    if (item.hasUntil) return `<p class="memo-num">${escapeHtml(item.untilNum)}</p><p class="memo-unit">天后</p>`
    if (item.hasSince) return `<p class="memo-num">${escapeHtml(item.sinceNum)}</p><p class="memo-unit">天</p>`
    return `<p class="memo-today is-muted">还没有下次</p>`
  }
  const bits = []
  if (item.hasSince) {
    bits.push(`<span class="node-metric"><span class="node-lab">已经</span><span class="node-num">${escapeHtml(item.sinceNum)}</span><span class="node-lab">天</span></span>`)
  }
  if (item.today) {
    bits.push(`<span class="node-metric on"><span class="node-lab">下次</span><span class="node-num">今天</span></span>`)
  } else if (item.hasUntil) {
    bits.push(`<span class="node-metric"><span class="node-lab">还有</span><span class="node-num">${escapeHtml(item.untilNum)}</span><span class="node-lab">天</span></span>`)
  }
  if (!bits.length) return `<p class="muted">还没开始数</p>`
  return `<div class="node-metrics">${bits.join("")}</div>`
}

function renderDates() {
  const profile = archiveData()
  const board = webDateBoard(profile)
  const writable = canWrite()
  const dates = (board.dates || []).slice().sort(compareMemoDate)
  const editing = findArchiveDate(state.editDateId)
  $("page-title").textContent = "纪念"
  $("page-sub").textContent = "把各个关键日子收成一枚印记。"
  $("main").innerHTML = `
    <section class="book-head">
      <div class="book-head-nav">
        <button class="cover-mark" data-act="close-archive" type="button">回到我们</button>
        <h2 class="cover-name">纪念</h2>
        <span></span>
      </div>
    </section>
    <section class="memo-head">
      <p class="memo-flourish">✦</p>
      <p class="memo-lead">生日、在一起、只对我们有意义的日子，都记在这里。</p>
    </section>
    <section class="memo-section">
      <div class="memo-section-head">
        <p class="memo-kicker">时间线</p>
        ${writable ? `<button class="link quiet" data-act="focus-add-date" type="button">记下一日</button>` : ""}
      </div>
      ${dates.length ? `<div class="rail-board">
        <div class="rail-cap" aria-hidden="true">✦</div>
        <div class="rail">${dates.map((item) => memoNodeHtml(item, writable)).join("")}</div>
        <div class="rail-cap end" aria-hidden="true">✦</div>
      </div>` : `<div class="rail-empty">
        <p class="memo-flourish">✦</p>
        <p class="rail-empty-title">还没有记下的日子</p>
        <p class="muted">生日、在一起那天，记下来就会落在这条线上。</p>
      </div>`}
    </section>
    ${writable ? `
    <section class="card form memo-form">
      <label class="muted">${editing ? "改这个日子" : "记下一日"}</label>
      <input id="a-title" class="input" placeholder="想叫它什么，比如 她的生日、在一起那天" value="${escapeHtml(editing ? editing.title : "")}" />
      <input id="a-date" class="input" type="date" value="${escapeHtml(editing ? (dateInputValue(editing.date) || dateInputValue(editing.dateLabel) || "") : "")}" />
      <label class="check"><input id="a-yearly" type="checkbox" ${editing ? (editing.yearly ? "checked" : "") : "checked"} /> 每年都数这一天</label>
      <div class="row-btns">
        ${editing ? `<button class="btn plain" data-act="cancel-edit-date" type="button">不改了</button>` : ""}
        <button class="btn primary" data-act="save-dates" type="button">${editing ? "改好了" : "收下，开始计时"}</button>
      </div>
    </section>` : ""}
  `
}

function toyousDateLabel(entry) {
  return postedAtLabel(entry)
}

function renderToyous() {
  const list = toyousEntries()
  const writable = canWrite()
  $("page-title").textContent = "想你"
  $("page-sub").textContent = "写给你的话，你也能看见。"
  $("main").innerHTML = `
    <div class="missive-page">
      ${writable ? `<section class="card missive-compose">
        <input id="t-title" class="input missive-title-input" maxlength="${TITLE_MAX}" placeholder="给这一篇起个小标题（可以不写）" value="${escapeHtml((state.draftToyouTitle || "").slice(0, TITLE_MAX))}" />
        <textarea id="t-body" maxlength="${BODY_MAX}" placeholder="这一刻想对他说的，想写就写。">${escapeHtml(state.draftBody || "")}</textarea>
        <p id="t-count" class="body-count">${Math.min((state.draftBody || "").length, BODY_MAX)} / ${BODY_MAX}</p>
        ${momentGridHtml()}
        <div class="missive-tools">
          ${state.editTovouId ? `<button class="btn plain" data-act="cancel-edit-toyou" type="button">不改了</button>` : ""}
          <button class="btn primary" id="t-save" type="button">${state.editTovouId ? "改好了" : "发表"}</button>
        </div>
      </section>` : ""}
      ${list.length ? list.map((entry) => `
        <article class="card missive" data-eid="${escapeHtml(entry.id)}">
          ${editTitleValue(entry) ? `<h3 class="missive-title">${escapeHtml(editTitleValue(entry))}</h3>` : ""}
          ${foldedTextHtml(entry.id, entry.body || "", "missive-body")}
          ${toyouPhotosHtml(entry)}
          <p class="muted missive-time">${escapeHtml(toyousDateLabel(entry))}</p>
          ${writable ? `<div class="missive-actions">
            <button class="link quiet" data-act="edit-toyou" data-id="${escapeHtml(entry.id)}" type="button">改</button>
            <button class="link quiet" data-act="delete" data-id="${escapeHtml(entry.id)}" type="button">去掉</button>
          </div>` : ""}
        </article>
      `).join("") : `<div class="empty"><p>还没有想对你说的话。</p></div>`}
    </div>
  `
  window.requestAnimationFrame(watchLetters)
}

function recentCoverHtml(file) {
  if (!file) return `<span class="thumb-empty">字</span>`
  const small = thumbSrc(file)
  if (small) return `<img src="${escapeHtml(small)}" data-full="${escapeHtml(fileUrl(file))}" onerror="imgFail(this)" alt="" loading="lazy" decoding="async" />`
  if (file.mime.startsWith("video/")) return `<span class="thumb-empty">▶</span>`
  return `<img src="${escapeHtml(fileUrl(file))}" alt="" loading="lazy" decoding="async" />`
}

// 写下页底部：最近放进来的几组，方便回头改字、改照片、看上传时间
function recentComposeHtml() {
  const list = bookEntries()
    .filter((entry) => entry.type === "photo" || entry.type === "video")
    .sort((a, b) => addedAt(b) - addedAt(a))
  if (!list.length) return ""
  const shown = list.slice(0, state.recentShown)
  return `<section class="card form recent-writes">
    <h3 class="recent-head">最近写下</h3>
    <ul class="recent-list">${shown.map((entry) => {
      const media = mediaFiles(entry)
      const id = escapeHtml(entry.id)
      return `<li class="recent-item${entry.id === state.editComposeId ? " is-editing" : ""}">
        <button class="recent-open" data-act="open-recent" data-id="${id}" type="button">
          <span class="recent-thumb">${recentCoverHtml(media[0])}</span>
          <span class="recent-text">
            <b>${escapeHtml(prettyTitle(entry) || "照片集")}</b>
            <em>${escapeHtml(formatStamp(addedAt(entry)))} · ${media.length} 张</em>
          </span>
        </button>
        <span class="recent-ops">
          <button class="link quiet" data-act="edit-compose" data-id="${id}" type="button">改</button>
          <button class="link quiet" data-act="delete" data-id="${id}" type="button">去掉</button>
        </span>
      </li>`
    }).join("")}</ul>
    ${list.length > shown.length ? `<button class="btn plain" data-act="more-recent" type="button">再看更多（还有 ${list.length - shown.length} 组）</button>` : ""}
  </section>`
}

let visitCache = []
let visitFilter = { q: "", who: "", ip: "", range: "7d", from: "", to: "" }

function visitLastedLabel(ms) {
  const sec = Math.round(Number(ms || 0) / 1000)
  if (!sec) return ""
  if (sec < 60) return `${sec}秒`
  const min = Math.floor(sec / 60)
  const rest = sec % 60
  if (min < 60) return rest ? `${min}分${rest}秒` : `${min}分钟`
  return `${Math.floor(min / 60)}小时${min % 60}分`
}

function visitDeviceId() {
  const key = "om_did"
  try {
    let id = String(localStorage.getItem(key) || "").toLowerCase()
    if (!/^[a-f0-9]{16}$/.test(id)) {
      const bytes = new Uint8Array(8)
      crypto.getRandomValues(bytes)
      id = Array.from(bytes, (item) => item.toString(16).padStart(2, "0")).join("")
      localStorage.setItem(key, id)
    }
    return id
  } catch (error) {
    return ""
  }
}

function visitDeviceHint() {
  const ua = navigator.userAgent || ""
  const data = navigator.userAgentData || {}
  const width = Number(window.screen && window.screen.width) || 0
  const height = Number(window.screen && window.screen.height) || 0
  return {
    platform: String(data.platform || navigator.platform || "").slice(0, 40),
    mobile: !!(data.mobile || /Phone|Mobile|Android|iPhone|iPad|OpenHarmony|HarmonyOS/i.test(ua)),
    screen: width && height ? `${width}x${height}` : ""
  }
}

function visitDevice(ua, stored) {
  if (stored) return String(stored)
  const text = String(ua || "")
  const wechat = /MicroMessenger|WeChat|Weixin/i.test(text)
  const harmony = text.match(/OpenHarmony[/\s]?([\d.]+)?/i) || text.match(/HarmonyOS[/\s]?([\d.]+)?/i)
  let kind = "未知设备"
  if (/iPhone/i.test(text)) {
    const ios = text.match(/OS (\d+)[_.]/)
    kind = ios ? `iPhone · iOS ${ios[1]}` : "iPhone"
  } else if (/iPad/i.test(text)) {
    kind = "iPad"
  } else if (harmony) {
    kind = harmony[1] ? `鸿蒙 ${String(harmony[1]).split(".")[0]} 手机` : "鸿蒙手机"
  } else if (/Android/i.test(text)) {
    const ver = text.match(/Android[\s/]?([\d.]+)/i)
    kind = ver ? `安卓 ${String(ver[1]).split(".")[0]} 手机` : "安卓手机"
  } else if (/Windows/i.test(text)) {
    kind = "Windows 电脑"
  } else if (/Macintosh|Mac OS X/i.test(text)) {
    kind = "Mac"
  } else if (/Phone|Mobile/i.test(text)) {
    kind = "手机"
  } else if (/Linux|CrOS/i.test(text)) {
    kind = "电脑"
  }
  return wechat ? `${kind} · 微信` : kind
}

function visitIsPhone(item) {
  return /手机|iPhone|iPad|安卓|鸿蒙/.test(visitDevice(item.ua, item.device))
}

function visitWhoLabel(who) {
  if (who === "edit") return "能改"
  if (who === "view") return "只能看"
  return "未知"
}

function visitIsp(isp) {
  const text = String(isp || "")
  const local = text.match(/(上海|广东|浙江|江苏|北京|重庆|四川|湖北|湖南|河南|山东|福建|安徽|江西|广西|云南|贵州|海南|辽宁|吉林|黑龙江|山西|陕西|甘肃|青海|宁夏|西藏|新疆|内蒙古|天津|河北)(移动|联通|电信)/)
  if (local) return local[0]
  if (/移动|Mobile/i.test(text)) return "中国移动"
  if (/联通|Unicom/i.test(text)) return "中国联通"
  if (/电信|Telecom/i.test(text)) return "中国电信"
  return text
}

function visitPlace(item) {
  const region = String(item.region || "").trim()
  const city = String(item.city || "").trim()
  let place = ""
  if (!region && !city) place = "归属未知"
  else if (city === "新加坡" || region === "新加坡") place = "新加坡"
  else if (!city || city === region || region.includes(city.replace(/[市区县]$/, ""))) place = region
  else if (region.includes(city) || city.includes(region.replace(/[省市]$/, ""))) place = region
  else place = `${region} · ${city}`
  const mobile = visitIsPhone(item) && /移动|联通|电信|Mobile|Unicom|Telecom/i.test(item.isp || "")
  if (mobile && place !== "归属未知") return `约${place}`
  return place
}

function visitDayLabel(stamp) {
  const date = new Date(Number(stamp || 0))
  if (!stamp || Number.isNaN(date.getTime())) return ""
  const now = new Date()
  if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()) return "今天"
  if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日`
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`
}

function visitRangeStart(range) {
  const now = new Date()
  if (range === "today") {
    now.setHours(0, 0, 0, 0)
    return now.getTime()
  }
  if (range === "3d") return Date.now() - 3 * 24 * 60 * 60 * 1000
  if (range === "7d") return Date.now() - 7 * 24 * 60 * 60 * 1000
  return 0
}

function visitSearchBlob(item) {
  return [item.ip, item.region, item.city, item.isp, visitWhoLabel(item.who), visitDevice(item.ua, item.device), visitPlace(item)].join(" ").toLowerCase()
}

function visitInRange(item) {
  const at = Number(item.at || 0)
  if (visitFilter.range === "custom") {
    const from = visitFilter.from ? new Date(`${visitFilter.from}T00:00:00`).getTime() : 0
    const to = visitFilter.to ? new Date(`${visitFilter.to}T23:59:59`).getTime() : 0
    if (from && at < from) return false
    if (to && at > to) return false
    return true
  }
  const start = visitRangeStart(visitFilter.range)
  return !start || at >= start
}

function rosterVisits() {
  const q = visitFilter.q.trim().toLowerCase()
  return visitCache.filter((item) => {
    if (visitFilter.who && item.who !== visitFilter.who) return false
    if (!visitInRange(item)) return false
    if (q && !visitSearchBlob(item).includes(q)) return false
    return true
  })
}

function filteredVisits() {
  return rosterVisits().filter((item) => !visitFilter.ip || item.ip === visitFilter.ip)
}

function groupedVisitPeople(list) {
  const map = new Map()
  list.forEach((item) => {
    const key = item.ip || "没有IP"
    let group = map.get(key)
    if (!group) {
      group = { ip: item.ip || "", last: item, count: 0, whos: new Set() }
      map.set(key, group)
    }
    group.count += 1
    if (item.who) group.whos.add(item.who)
    if (Number(item.at || 0) > Number(group.last.at || 0)) group.last = item
  })
  return Array.from(map.values())
}

function visitPeopleHtml(groups) {
  if (!groups.length) return `<p class="muted">这段时间没有来访。</p>`
  return groups.map((group) => {
    const on = visitFilter.ip && visitFilter.ip === group.ip
    const last = group.last
    const who = Array.from(group.whos).map(visitWhoLabel).join(" / ")
    const isp = visitIsp(last.isp)
    return `<button type="button" class="visit-person${on ? " on" : ""}" data-visit-ip="${escapeHtml(group.ip)}">
      <span class="visit-person-top">
        <b>${escapeHtml(visitPlace(last))}${isp ? ` · ${escapeHtml(isp)}` : ""}</b>
        <em>${group.count}次</em>
      </span>
      <span>${escapeHtml(visitDevice(last.ua, last.device))}${who ? ` · ${escapeHtml(who)}` : ""}</span>
      <span class="did-line">${last.did ? `设备号 ${escapeHtml(last.did)}` : "设备号 无"}</span>
      <span class="visit-person-ip">${escapeHtml(group.ip || "没有IP")} · ${escapeHtml(formatStamp(last.at) || "")}</span>
    </button>`
  }).join("")
}

// 一次来访里的详细操作，折叠起来：点开才看得到每一步
function visitOpsHtml(item) {
  const list = Array.isArray(item.events) ? item.events : []
  if (!list.length) return ""
  const hot = list.filter((e) => e.k === "add" || e.k === "edit" || e.k === "del").length
  const clock = (t) => {
    const d = new Date(Number(t) * 1000)
    const p = (n) => String(n).padStart(2, "0")
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  }
  return `<details class="ops">
    <summary>操作明细（${list.length} 项${hot ? ` · 含改动 ${hot} 项` : ""}）</summary>
    <ol class="ops-list">${list.map((e) => `<li class="ops-${escapeHtml(e.k)}"><time>${clock(e.t)}</time><span>${escapeHtml(e.d)}</span></li>`).join("")}</ol>
  </details>`
}

function visitLogHtml(visits) {
  if (!visits.length) return `<p class="muted">没有符合的记录。</p>`
  let lastDay = ""
  const rows = []
  const hideIp = !!visitFilter.ip
  visits.forEach((item) => {
    const day = visitDayLabel(item.at)
    if (day && day !== lastDay) {
      rows.push(`<li class="visit-day">${escapeHtml(day)}</li>`)
      lastDay = day
    }
    const device = visitDevice(item.ua, item.device)
    const ip = item.ip || "没有IP"
    rows.push(`<li class="visit-row is-${escapeHtml(item.who || "unknown")}">
      <div class="visit-row-top">
        <b>${escapeHtml(formatStamp(item.at) || "")}</b>
        <span class="visit-who">${escapeHtml(visitWhoLabel(item.who))}</span>
      </div>
      <strong class="visit-device">${escapeHtml(device)}</strong>
      <span class="did-line">${item.did ? `设备号 ${escapeHtml(item.did)}` : "设备号 无"}</span>
      <em class="stay">${item.lasted ? escapeHtml(visitLastedLabel(item.lasted)) : "时长未知"}${item.uses ? ` · ${escapeHtml(String(item.uses).replace(/,/g, " / "))}` : " · 还没记下用过什么"}</em>
      ${visitOpsHtml(item)}
      ${hideIp ? "" : `<button type="button" class="visit-ip" data-visit-ip="${escapeHtml(item.ip || "")}">${escapeHtml(ip)}</button>`}
    </li>`)
  })
  return `<ul class="visit-logs">${rows.join("")}</ul>`
}

function paintVisitList() {
  const list = $("visit-list")
  const people = $("visit-people")
  const sum = $("visit-sum")
  const dates = $("visit-dates")
  const roster = rosterVisits()
  const visits = filteredVisits()
  const groups = groupedVisitPeople(roster)
  const ips = new Set(roster.map((item) => item.ip).filter(Boolean))
  if (dates) dates.classList.toggle("hidden", visitFilter.range !== "custom")
  if (people) people.innerHTML = visitPeopleHtml(groups)
  if (list) {
    if (!roster.length) list.innerHTML = ""
    else if (!visitFilter.ip && groups.length > 1) {
      list.innerHTML = `<p class="muted visit-hint">点上面一位，只看他的记录。</p>`
    } else {
      list.innerHTML = visitLogHtml(visits)
    }
  }
  document.querySelector(".visit-sheet")?.classList.toggle("is-focus", Boolean(visitFilter.ip || groups.length <= 1))
  if (sum) {
    if (visitFilter.ip) sum.textContent = visits.length ? `这台 ${visits.length} 次 · 再点一次取消` : "这台这段时间没有记录"
    else sum.textContent = roster.length ? `${ips.size} 位来访 · ${roster.length} 次` : "没有符合的记录"
  }
  document.querySelectorAll("[data-visit-who]").forEach((btn) => {
    btn.classList.toggle("on", (btn.dataset.visitWho || "") === visitFilter.who)
  })
  document.querySelectorAll("[data-visit-range]").forEach((btn) => {
    btn.classList.toggle("on", (btn.dataset.visitRange || "7d") === visitFilter.range)
  })
}

async function fillVisitLog() {
  const box = $("visit-log")
  if (!box || !canWrite()) return
  if (!window.Cloud || !Cloud.on()) {
    if ($("visit-people")) $("visit-people").innerHTML = `<p class="muted">现在连的不是云端。</p>`
    return
  }
  try {
    visitCache = await Cloud.visits()
    paintVisitList()
  } catch (error) {
    if ($("visit-people")) $("visit-people").innerHTML = `<p class="muted">暂时读不到。</p>`
  }
}

function openVisitSheet() {
  if (!canWrite()) return
  markVisitUse("来访")
  const sheet = $("sheet")
  if (!sheet) return
  visitFilter = { q: "", who: "", ip: "", range: "7d", from: "", to: "" }
  document.body.classList.add("has-sheet")
  sheet.classList.remove("hidden")
  sheet.innerHTML = `
    <div class="sheet-card visit-sheet">
      <div class="sheet-top">
        <div><p class="sheet-date">来访</p></div>
        <div class="sheet-tools">
          <button class="link quiet" data-act="close-sheet" type="button">合上</button>
        </div>
      </div>
      <div class="sheet-words" id="visit-log">
        <div class="quiet-chips visit-chips visit-chips-time">
          <button type="button" class="chip" data-visit-range="today">今天</button>
          <button type="button" class="chip" data-visit-range="3d">3天</button>
          <button type="button" class="chip on" data-visit-range="7d">7天</button>
          <button type="button" class="chip" data-visit-range="all">全部</button>
          <button type="button" class="chip" data-visit-range="custom">自选</button>
        </div>
        <div id="visit-dates" class="visit-dates hidden">
          <input id="visit-from" class="visit-date" type="date" />
          <span>至</span>
          <input id="visit-to" class="visit-date" type="date" />
        </div>
        <div class="quiet-chips visit-chips">
          <button type="button" class="chip on" data-visit-who="">全部</button>
          <button type="button" class="chip" data-visit-who="view">只能看</button>
          <button type="button" class="chip" data-visit-who="edit">能改</button>
        </div>
        <input id="visit-q" class="visit-search" type="search" placeholder="搜地点、设备、IP" autocomplete="off" />
        <p id="visit-sum" class="visit-sum muted"></p>
        <div id="visit-people" class="visit-people"></div>
        <div id="visit-list"><p class="muted">…</p></div>
      </div>
    </div>
  `
  $("visit-q")?.addEventListener("input", (event) => {
    visitFilter.q = event.target.value || ""
    paintVisitList()
  })
  const onDate = () => {
    visitFilter.from = $("visit-from")?.value || ""
    visitFilter.to = $("visit-to")?.value || ""
    visitFilter.range = (visitFilter.from || visitFilter.to) ? "custom" : "all"
    paintVisitList()
  }
  $("visit-from")?.addEventListener("change", onDate)
  $("visit-to")?.addEventListener("change", onDate)
  fillVisitLog()
}

function renderAdd() {
  state.compose = "photo"
  state.about = "us"
  const editing = state.editComposeId ? state.entries.find((item) => item.id === state.editComposeId) : null
  $("main").innerHTML = `
    <button class="cover-mark" data-tab="us" type="button">回到我们</button>
    <section class="card form">
      ${editing ? `<p class="muted compose-editing">正在改：${escapeHtml(prettyTitle(editing) || "照片集")}</p>` : ""}
      <input id="f-title" class="input compose-title" maxlength="${TITLE_MAX}" placeholder="这一集想叫什么，比如 海边那天下午" value="${escapeHtml((state.draftTitle || "").slice(0, TITLE_MAX))}" />
      <textarea id="f-body" class="compose-body" maxlength="${BODY_MAX}" placeholder="写给她看的话，点开会在照片旁边。">${escapeHtml(state.draftBody || "")}</textarea>
      <p id="f-count" class="body-count">${Math.min((state.draftBody || "").length, BODY_MAX)} / ${BODY_MAX}</p>
      ${momentGridHtml({ inputId: "f-files", accept: "image/*,video/*" })}
      ${editing ? `<div class="row-btns">
        <button class="btn plain" data-act="cancel-edit-compose" type="button">不改了</button>
        <button class="btn primary" id="f-save" type="button">改好了</button>
      </div>` : `<button class="btn primary" id="f-save" type="button">放进我们的册子</button>`}
    </section>
    ${recentComposeHtml()}
    <section class="card form">
      ${backdropUrl() ? `<img class="backdrop-pick" src="${backdropUrl()}" alt="" />` : ""}
      <div class="row-btns">
        <label class="btn ghost file-btn">换封面背景<input id="f-backdrop" type="file" accept="image/*" /></label>
        ${backdropEntry() ? `<button class="btn plain" data-act="clear-backdrop" type="button">还原底色</button>` : ""}
      </div>
    </section>
    <section class="card form">
      <ul class="bgm-list">
        ${bgmTracks().map((track) => `
          <li class="${track.id === bgmActiveId() ? "on" : ""}">
            <button class="bgm-pick" data-act="play-bgm" data-id="${escapeHtml(track.id)}" type="button">${escapeHtml(track.name)}${track.custom ? "" : "（内置）"}</button>
            ${track.id === bgmActiveId() ? `<span class="bgm-now">正在听</span>` : ""}
            ${track.id === bgmDefaultId()
              ? `<span class="bgm-def">开场默认</span>`
              : `<button class="btn plain bgm-drop" data-act="default-bgm" data-id="${escapeHtml(track.id)}" type="button">设为默认</button>`}
            ${track.custom ? `<button class="btn plain bgm-drop" data-act="remove-bgm" data-id="${escapeHtml(track.id)}" type="button">去掉</button>` : ""}
          </li>
        `).join("")}
      </ul>
      <p id="bgm-status" class="muted hidden"></p>
      <div class="row-btns">
        <button class="btn ghost" data-act="pick-bgm" type="button">${bgmFiles(bgmEntry()).length ? "再加一首" : "放入背景音乐"}</button>
        <input id="f-bgm" class="sr-file" type="file" accept=".mp3,.m4a,audio/*,*/*" multiple />
        ${bgmFiles(bgmEntry()).length ? `<button class="btn plain" data-act="clear-bgm" type="button">清空自选音乐</button>` : ""}
      </div>
    </section>
  `
}

function titlePlaceholder(type) {
  if (type === "photo") return "这一集想叫什么，比如 海边那天下午"
  if (type === "letter") return "这一封，想叫它什么"
  if (type === "chat") return "这段对话，想叫它什么"
  if (type === "note") return "这一句，想叫它什么"
  if (type === "toyou") return ""
  return "想叫这一天什么"
}

function bodyPlaceholder(type) {
  if (type === "photo") return "写给她看的话，点开会在照片旁边。"
  if (type === "letter") return "写给对方的话，或给这封信留一句旁注。"
  if (type === "chat") return "把要留下的那段对话贴进来，或放入电脑上导出的 txt / html。"
  if (type === "note") return "一句当时想记下的话。"
  if (type === "toyou") return "想对你说的，写在这里。"
  return "想写下的话"
}

function renderMine() {
  const count = (who) => state.entries.filter((item) => inferWho(item) === who).length
  $("main").innerHTML = `
    <section class="cover">
      <p class="cover-mark">只给你们</p>
      <h2 class="cover-name">我们</h2>
      <div class="flourish" aria-hidden="true"><span></span></div>
      <p class="cover-line">贺紫钦，和这本册子</p>
    </section>
    <div class="stats">
      <div class="card stat"><b>${count("her")}</b><span>紫钦</span></div>
      <div class="card stat"><b>${count("us")}</b><span>我们</span></div>
      <div class="card stat"><b>${count("words")}</b><span>字</span></div>
    </div>
    <section class="card list">
      <h3>可以放进来</h3>
      <p>紫钦的照片、视频</p>
      <p>两个人的合照、视频</p>
      <p>想留下的对话、信、一句话</p>
    </section>
    <button class="btn danger block" data-act="clear" type="button" style="margin-top:18px">清空这本册子</button>
  `
}

function lookThumbs(gallery, index) {
  if (gallery.length < 2) return ""
  return `<div class="look-thumbs">${gallery.map((tile, i) => `
    <button class="look-thumb ${i === index ? "on" : ""}" data-slide-to="${i}" type="button">
      ${thumbSrc(tile.file)
        ? `<img src="${escapeHtml(thumbSrc(tile.file))}" data-full="${escapeHtml(fileUrl(tile.file))}" onerror="imgFail(this)" alt="" loading="lazy" decoding="async" />`
        : tile.file.mime.startsWith("video/")
          ? `<video src="${fileUrl(tile.file)}" muted playsinline preload="metadata"></video>`
          : `<img src="${fileUrl(tile.file)}" alt="" loading="lazy" decoding="async" />`}
    </button>`).join("")}</div>
    <p class="look-count">${index + 1} / ${gallery.length}</p>`
}

function lookStage(gallery) {
  const index = Math.max(0, Math.min(state.slide, gallery.length - 1))
  state.slide = index
  const tile = gallery[index]
  if (!tile) return ""
  const file = tile.file
  return `
    <div id="look-stage" class="look-stage">
      ${gallery.length > 1 ? `<button class="look-nav prev" data-slide-step="-1" type="button">‹</button>` : ""}
      <div class="media-frame">
        ${file.mime.startsWith("video/")
          ? `<video class="hero-img" src="${fileUrl(file)}" controls playsinline></video>`
          : `<img class="hero-img" src="${fileUrl(file)}" alt="" />`}
      </div>
      ${gallery.length > 1 ? `<button class="look-nav next" data-slide-step="1" type="button">›</button>` : ""}
    </div>
    ${lookThumbs(gallery, index)}
  `
}

function renderLookPage({ title, date, words, gallery, docs, deleteId }) {
  $("page-title").textContent = title
  $("page-sub").textContent = date
  $("main").innerHTML = `
    <div class="flourish" aria-hidden="true"><span></span></div>
    ${gallery.length ? lookStage(gallery) : ""}
    ${words}
    ${docs}
    <div class="row-btns" style="margin-top:16px">
      <button class="btn plain" data-act="back" type="button">返回</button>
      ${deleteId ? `<button class="btn danger" data-act="delete" data-id="${deleteId}" type="button">删除</button>` : ""}
    </div>
  `
  bindLookSwipe((step) => {
    if (!gallery.length) return
    state.slide = (state.slide + step + gallery.length) % gallery.length
    const next = gallery[state.slide]
    if (next) {
      state.view = next.entry.id
      state.fileId = next.file.id || ""
    }
    render()
  })
}

function fileDocs(files) {
  return (files || []).map((file) => {
    if (file.mime.startsWith("image/") || file.mime.startsWith("video/")) return ""
    if (file.mime === "application/pdf" || /\.pdf$/i.test(file.name)) {
      return `<iframe class="preview-frame" src="${fileUrl(file)}" title="${escapeHtml(file.name)}"></iframe>`
    }
    return `<section class="card form"><p>${escapeHtml(file.name)}</p><a class="btn ghost" href="${fileUrl(file)}" download="${escapeHtml(file.name)}">打开这封信</a></section>`
  }).join("")
}

function renderDetail(id) {
  const entry = state.entries.find((item) => item.id === id)
  if (!entry) {
    state.view = null
    return render()
  }
  const gallery = mediaFiles(entry).map((file) => ({ entry, file }))
  state.slide = Math.min(state.slide, Math.max(gallery.length - 1, 0))
  renderLookPage({
    title: prettyTitle(entry) || (inferWho(entry) === "us" ? "我们" : "字"),
    date: "",
    words: entry.body ? foldedTextHtml(entry.id, entry.body, "letter-sheet") : "",
    gallery,
    docs: fileDocs(entry.files),
    deleteId: entry.id
  })
}

function renderDayLook(key) {
  const days = usYearGroups(bookEntries()).flatMap((block) => block.seasons.flatMap((season) => season.days))
  const day = days.find((item) => item.key === key)
  if (!day) {
    state.dayKey = ""
    return render()
  }
  const gallery = dayMedia(day)
  const words = day.entries.filter((item) => item.body).map((item) => foldedTextHtml(item.id, item.body, "letter-sheet")).join("")
  const docs = day.entries.map((item) => fileDocs(item.files)).join("")
  const titled = day.entries.find((item) => prettyTitle(item))
  state.slide = Math.min(state.slide, Math.max(gallery.length - 1, 0))
  renderLookPage({
    title: prettyTitle(titled || day.entries[0]),
    date: "",
    words,
    gallery,
    docs,
    deleteId: day.entries.length === 1 ? day.entries[0].id : ""
  })
}

function isTrial(entry) {
  if (isBackdrop(entry) || isBgm(entry)) return false
  return !!entry.demo || String(entry.title || "").startsWith("试片")
}

let lingerWait = 0
let albumWander = 0
const trackSeeds = new WeakMap()

function updateLinger() {
  const walls = Array.from(document.querySelectorAll("[data-wall]"))
  if (!walls.length) return
  for (const wall of walls) {
    const items = Array.from(wall.querySelectorAll(".polaroid, .capsule"))
    if (!items.length) continue
    const box = wall.getBoundingClientRect()
    const hovered = items.find((el) => el.matches(":hover"))
    let best = hovered || null
    let bestDist = Infinity
    if (!hovered) {
      const mid = box.left + box.width * 0.4
      for (const el of items) {
        const item = el.getBoundingClientRect()
        if (item.right < box.left || item.left > box.right) continue
        if (item.bottom < box.top || item.top > box.bottom) continue
        const dist = Math.abs((item.left + item.right) / 2 - mid)
        if (dist < bestDist) {
          bestDist = dist
          best = el
        }
      }
    }
    for (const el of items) el.classList.toggle("is-lingering", el === best)
  }
}

function fillTrackSet(track) {
  const wall = track.closest("[data-wall]")
  const set = track.querySelector(".track-set")
  if (!wall || !set || !set.children.length) return 0
  if (!trackSeeds.has(set)) trackSeeds.set(set, set.innerHTML)
  const seed = trackSeeds.get(set)
  const copies = Array.from(track.querySelectorAll(".track-set"))
  const need = Math.max(wall.clientWidth, 360) + 32
  let guard = 0
  while (set.offsetWidth < need && guard < 8) {
    set.insertAdjacentHTML("beforeend", seed)
    guard += 1
  }
  copies.forEach((copy, i) => {
    if (i && copy.innerHTML !== set.innerHTML) copy.innerHTML = set.innerHTML
  })
  return set.offsetWidth
}

function syncTrackMotion(track) {
  const width = fillTrackSet(track) || 480
  track.style.setProperty("--wall-dur", `${Math.max(12, width / 42)}s`)
  // 副本被重写后，里面新生成的图要重新交给懒加载
  observeLazyImages(track)
}

function bindWalls() {
  document.querySelectorAll("[data-track]").forEach((track) => {
    syncTrackMotion(track)
    track.querySelectorAll("img").forEach((img) => {
      if (img.complete) return
      img.addEventListener("load", () => syncTrackMotion(track), { once: true })
    })
  })
  document.querySelectorAll("[data-wall]").forEach((wall) => {
    wall.addEventListener("pointerdown", (event) => {
      if (event.target.closest(".polaroid, .capsule")) wall.classList.add("is-paused")
    })
    wall.addEventListener("pointerup", () => {
      window.setTimeout(() => wall.classList.remove("is-paused"), 1000)
    })
    wall.addEventListener("pointercancel", () => wall.classList.remove("is-paused"))
    if (window.matchMedia("(hover: hover)").matches) {
      wall.addEventListener("pointerover", (event) => {
        if (event.target.closest(".polaroid, .capsule")) wall.classList.add("is-paused")
      })
      wall.addEventListener("pointerout", (event) => {
        const item = event.target.closest(".polaroid, .capsule")
        if (!item) return
        const next = event.relatedTarget && event.relatedTarget.closest && event.relatedTarget.closest(".polaroid, .capsule")
        if (!next) wall.classList.remove("is-paused")
      })
    }
  })
  observeLazyImages(document)
  window.setTimeout(updateLinger, 80)
}

function bindAlbumMotion() {
  window.clearInterval(albumWander)
  albumWander = 0
  const album = document.querySelector("[data-album]")
  if (!album || prefersQuietMotion()) return
  const featured = Array.from(album.querySelectorAll(".album-tile.is-featured"))
  const rest = Array.from(album.querySelectorAll(".album-tile:not(.is-featured)"))
  rest.forEach((el, i) => {
    el.style.animationDelay = `${Math.min(i, 18) * 0.05}s`
  })
  if (featured.length > 1) featured[0].classList.add("is-awake")
  if (!featured.length && rest.length < 2) return
  let featuredAt = 0
  let restAt = 0
  albumWander = window.setInterval(() => {
    if (featured.length > 1) {
      featuredAt = (featuredAt + 1) % featured.length
      featured.forEach((el, i) => el.classList.toggle("is-awake", i === featuredAt))
    }
    if (rest.length > 1) {
      restAt = (restAt + 1 + Math.floor(Math.random() * 2)) % rest.length
      rest.forEach((el, i) => el.classList.toggle("is-awake", i === restAt))
    }
  }, 2200)
}

function queueLinger(immediate) {
  window.clearTimeout(lingerWait)
  if (immediate) {
    updateLinger()
    return
  }
  lingerWait = window.setTimeout(updateLinger, 180)
}

function bindEvents() {
  if ($("bgm-btn")) $("bgm-btn").addEventListener("click", toggleBgm)
  if ($("bgm-prev")) $("bgm-prev").addEventListener("click", () => skipBgm(-1))
  if ($("bgm-next")) $("bgm-next").addEventListener("click", () => skipBgm(1))
  if ($("gate-btn")) $("gate-btn").addEventListener("click", unlock)
  if ($("gate-input")) {
    $("gate-input").addEventListener("keydown", (event) => {
      if (event.key === "Enter") unlock()
    })
  }
  const tabbar = document.querySelector(".tabbar")
  let addHoldTimer = 0
  let addHoldFired = false
  const clearAddHold = () => {
    if (addHoldTimer) {
      window.clearTimeout(addHoldTimer)
      addHoldTimer = 0
    }
  }
  tabbar?.addEventListener("pointerdown", (event) => {
    const tab = event.target.closest('[data-tab="add"]')
    if (!tab || !canWrite()) return
    addHoldFired = false
    clearAddHold()
    addHoldTimer = window.setTimeout(() => {
      addHoldTimer = 0
      addHoldFired = true
      openVisitSheet()
    }, 2000)
  })
  tabbar?.addEventListener("pointerup", clearAddHold)
  tabbar?.addEventListener("pointercancel", clearAddHold)
  tabbar?.addEventListener("pointerleave", clearAddHold)
  tabbar?.addEventListener("contextmenu", (event) => {
    if (!canWrite() || !event.target.closest('[data-tab="add"]')) return
    event.preventDefault()
  })
  tabbar?.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-tab]")
    if (!tab) return
    if (addHoldFired) {
      addHoldFired = false
      event.preventDefault()
      event.stopPropagation()
      return
    }
    switchTab(tab.dataset.tab)
  })
  $("main")?.addEventListener("click", onMainClick)
  $("sheet")?.addEventListener("click", onSheetClick)
  $("peek")?.addEventListener("click", (event) => {
    if (state.albumSwiped) {
      state.albumSwiped = false
      return
    }
    const step = event.target.closest("[data-peek-step]")
    if (step) {
      stepPeek(Number(step.dataset.peekStep))
      return
    }
    if (event.target.closest(".peek-media")) return
    closePeek()
  })
  bindPeekSwipe()
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (cropOpen()) closeCropper()
      else if (state.peek >= 0) closePeek()
      else if (state.tale.phase === "intro" || state.tale.phase === "play") finishTale()
      else closeSheet()
      return
    }
    if (state.peek >= 0) {
      if (event.key === "ArrowLeft") stepPeek(-1)
      if (event.key === "ArrowRight") stepPeek(1)
      return
    }
    if (event.key === "ArrowLeft") stepAlbum(-1)
    if (event.key === "ArrowRight") stepAlbum(1)
  })
  $("main")?.addEventListener("input", (event) => {
    if (event.target.id !== "f-body" && event.target.id !== "t-body") return
    const n = Math.min(event.target.value.length, BODY_MAX)
    const el = $(event.target.id === "t-body" ? "t-count" : "f-count")
    if (el) el.textContent = `${n} / ${BODY_MAX}`
  })
  $("main")?.addEventListener("change", onMainChange)
  $("main")?.addEventListener("pointerover", (event) => {
    const item = event.target.closest(".polaroid, .capsule")
    if (!item) return
    queueLinger(true)
  })
  $("main")?.addEventListener("pointerout", (event) => {
    const item = event.target.closest(".polaroid, .capsule")
    if (!item) return
    const next = event.relatedTarget && event.relatedTarget.closest && event.relatedTarget.closest(".polaroid, .capsule")
    if (next === item) return
    queueLinger(true)
  })
  window.addEventListener("scroll", () => queueLinger(false), { passive: true })
  window.addEventListener("resize", () => {
    queueLinger(true)
    if (cropOpen()) layoutCrop(false)
  })
  const cropper = $("cropper")
  if (cropper) {
    cropper.addEventListener("click", async (event) => {
      const act = event.target.closest("[data-act]")
      if (!act) return
      if (act.dataset.act === "crop-cancel") {
        closeCropper()
        return
      }
      if (act.dataset.act === "crop-ok") {
        act.disabled = true
        act.textContent = "正在放上…"
        try {
          await confirmCrop()
        } catch (error) {
          alert(error.message || "换成背景失败")
          act.disabled = false
          act.textContent = "用这一条"
        }
      }
    })
    cropper.addEventListener("input", (event) => {
      if (event.target.id === "crop-zoom" && crop) setCropZoom(Number(event.target.value))
    })
    cropper.addEventListener("pointerdown", (event) => {
      if (!crop || !event.target.closest("#crop-board")) return
      event.preventDefault()
      const board = $("crop-board")
      if (board?.setPointerCapture) board.setPointerCapture(event.pointerId)
      if (!crop.pointers) crop.pointers = new Map()
      crop.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (crop.pointers.size === 2) {
        const pts = Array.from(crop.pointers.values())
        crop.pinch = {
          dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
          zoom: crop.zoom
        }
        crop.drag = null
      } else {
        crop.drag = { x: event.clientX, y: event.clientY }
        crop.pinch = null
      }
    })
    cropper.addEventListener("pointermove", (event) => {
      if (!crop?.pointers?.has(event.pointerId)) return
      crop.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      if (crop.pointers.size === 2 && crop.pinch) {
        const pts = Array.from(crop.pointers.values())
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
        if (crop.pinch.dist) setCropZoom(crop.pinch.zoom * (dist / crop.pinch.dist))
        const slider = $("crop-zoom")
        if (slider) slider.value = String(crop.zoom)
        return
      }
      if (!crop.drag) return
      moveCropBy(event.clientX - crop.drag.x, event.clientY - crop.drag.y)
      crop.drag = { x: event.clientX, y: event.clientY }
    })
    const endCropPointer = (event) => {
      if (!crop?.pointers) return
      crop.pointers.delete(event.pointerId)
      if (crop.pointers.size < 2) crop.pinch = null
      if (!crop.pointers.size) crop.drag = null
    }
    cropper.addEventListener("pointerup", endCropPointer)
    cropper.addEventListener("pointercancel", endCropPointer)
  }
}

function startBgm() {
  const audio = $("bgm")
  const btn = $("bgm-btn")
  if (!audio || !btn) return
  $("bgm-dock")?.classList.remove("hidden")
  applyBgm()
  audio.volume = 1
  const muted = sessionStorage.getItem("om_bgm") === "off"
  if (muted) {
    audio.pause()
    btn.classList.add("off")
    return
  }
  const play = audio.play()
  if (play && play.catch) {
    play.catch(() => btn.classList.add("off"))
  }
  btn.classList.toggle("off", audio.paused)
}

function toggleBgm() {
  markVisitUse("音乐")
  const audio = $("bgm")
  const btn = $("bgm-btn")
  if (!audio || !btn) return
  if (audio.paused) {
    sessionStorage.setItem("om_bgm", "on")
    audio.play().catch(() => {})
    btn.classList.remove("off")
    return
  }
  sessionStorage.setItem("om_bgm", "off")
  audio.pause()
  btn.classList.add("off")
}

function prefersQuietMotion() {
  return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

// ───────────── 放映：整个网站放成一部短片（逻辑在 show.js） ─────────────
// 云存储自带“即时缩图”：网址后面加参数就返回缩小后的图（保留拍照方向信息，浏览器照常转正）。只对云端的静态图用，其它原样返回。
function showImgUrl(url, mime) {
  if (!url || !/\.tcb\.qcloud\.la\//.test(url) || /[?#]/.test(url)) return url
  if (!/^image\/(jpeg|png|webp)$/.test(mime || "")) return url
  return `${url}?imageMogr2/thumbnail/1800x1800%3E/quality/80`
}

// 只把"放映要用的数据"整理成一份快照交给 show.js，放映本身不碰页面其它状态。
function showSnapshot() {
  const toImgs = (entry) => mediaFiles(entry).map((file) => {
    const small = thumbSrc(file)
    const src = fileUrl(file)
    if (file.mime.startsWith("video/")) {
      // 优先播放放映小视频；它出问题时，show.js 会退回原视频（orig）
      const clip = clipSrc(file)
      return src || clip ? { src: clip || src, orig: clip ? src : "", thumb: small || "", video: true } : null
    }
    // key：同一张照片重复上传过时，用"文件名+大小"认出来，放映里只放一次
    const key = file.name && file.size ? `${file.name}:${file.size}` : ""
    // 放映里照片只需要屏幕那么大：让云存储缩成 1800 像素长边（几百 KB），原图平均 1.2MB、最大十几 MB，网络慢时就是卡顿的来源
    const fast = showImgUrl(src, file.mime)
    return src ? { src: fast, orig: fast !== src ? src : "", thumb: small || src, key } : null
  }).filter(Boolean)
  const cover = coverPhoto()
  const coverSrc = cover && !cover.mime.startsWith("video/") ? fileUrl(cover) : ""
  const coverFast = showImgUrl(coverSrc, cover && cover.mime)
  return {
    now: Date.now(),
    cover: coverSrc ? { src: coverFast, orig: coverFast !== coverSrc ? coverSrc : "", thumb: thumbSrc(cover) || coverSrc } : null,
    entries: bookEntries().map((entry) => ({
      id: entry.id,
      title: entry.title && entry.title !== kindLabel(entry.type) ? entry.title : "",
      body: entry.body || "",
      at: entry.happenedAt || entry.createdAt || 0,
      images: toImgs(entry)
    })),
    toyous: toyousEntries().map((entry) => ({
      id: entry.id,
      title: entry.title && entry.title !== kindLabel(entry.type) ? entry.title : "",
      body: entry.body || "",
      at: entry.createdAt || entry.happenedAt || 0,
      images: toImgs(entry)
    })),
    dates: archiveData().dates || []
  }
}

let showHandle = null
let lastShowVersion = null // 刚看的这一遍如果有提前导出好的视频，这里就是它的下载信息

function startShow(opts) {
  if (showHandle) return true
  if (!window.Show) {
    flashNote("放映还没准备好，刷新一下再试")
    return false
  }
  const snap = showSnapshot()
  if (!snap.entries.some((item) => item.images.length) && !snap.toyous.length) {
    flashNote("还没有内容可以放映，先写下几页吧")
    return false
  }
  sessionStorage.setItem("om_show_seen", "1")
  stopTaleTimer()
  applyBgm() // 选好这次要放的背景音乐（正常进入时 startBgm 会做，直接进放映时要在这里做）
  const audio = $("bgm")
  showHandle = window.Show.play({
    snapshot: snap,
    record: !!(opts && opts.record), // 从首页点“保存成视频”进来：放映开始时直接录制
    pool: (window.SHOW_VIDEO && SHOW_VIDEO.versions) || [], // 提前导出好的几个版本；放映从中抽，看完就能下载同一版
    onVersion: (v) => { lastShowVersion = v },
    onEvent: (kind, info) => {
      if (kind === "start") logVisit("show", "开始放映")
      else if (kind === "exit") logVisit("show", info.ended ? "放映看完了" : `放映中途退出（看到 ${info.pct}%）`)
      else if (kind === "download") logVisit("dl", "点了下载这一遍")
    },
    seed: Number(new URLSearchParams(location.search).get("seed")) || 0, // 网址加 ?seed=数字 可固定某一种组合，不加则每次随机
    audio,
    muted: sessionStorage.getItem("om_bgm") === "off",
    onExit: () => {
      showHandle = null
      $("bgm-dock")?.classList.remove("hidden")
      if (audio) {
        const quiet = sessionStorage.getItem("om_bgm") === "off"
        if (quiet) audio.pause()
        else audio.play().catch(() => {})
      }
      state.tab = "us"
      state.archive = ""
      state.tale = { book: "us", phase: "wall", index: 0, scenes: [] }
      render()
    }
  })
  return true
}

// 直接进放映：有本地副本就立刻开场（后台同时读最新的），没有才等云端
async function openShowFast() {
  if (!dataLoaded && Cloud.on()) {
    const cached = readListCache()
    if (cached) {
      state.entries = sortedEntries(cached)
      ensureLoaded().catch(() => {})
      beginShow()
      return
    }
  }
  if (!dataLoaded) {
    try {
      await ensureLoaded()
    } catch (error) {
      try {
        await ensureLoaded()
      } catch (again) {
        showSplash(false)
        $("gate").classList.remove("hidden")
        flashNote("云端读取失败，刷新一下再试")
        return
      }
    }
  }
  beginShow()
}

// 放映前的“正在翻开”幕布：直接进放映时，不先闪出主界面，也不去加载主界面的缩略图（省下带宽给放映）
function showSplash(on) {
  $("show-splash")?.classList.toggle("hidden", !on)
}

// 数据已就绪：让主界面留在放映后面（先不渲染），直接开始放映
function beginShow() {
  markVisitUse("放映")
  $("gate").classList.add("hidden")
  $("app").classList.remove("hidden")
  if (startShow()) {
    window.requestAnimationFrame(() => showSplash(false))
    return
  }
  showSplash(false)
  render()
  startBgm()
}

// 导出视频用：页面不播放，由 _tools/export-show.js 一帧一帧取画面
function startShowExport() {
  const snap = showSnapshot()
  const qs = new URLSearchParams(location.search)
  window.__show = window.Show.exportMode({ snapshot: snap, dpr: Number(qs.get("dpr")) || 2, seed: Number(qs.get("seed")) || 0 })
  window.__showReady = true
}

function openTheBook() {
  markVisitUse("我们")
  const folio = $("folio")
  $("gate").classList.add("hidden")
  $("app").classList.remove("hidden")
  render()
  startBgm()
  if (!folio || prefersQuietMotion()) return
  folio.classList.remove("hidden", "is-open")
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => folio.classList.add("is-open"))
  })
  window.setTimeout(() => {
    folio.classList.add("hidden")
    folio.classList.remove("is-open")
  }, 1100)
}

async function unlock() {
  const code = $("gate-input").value.trim().toLowerCase()
  if (!ACCESS[code]) {
    $("gate-error").classList.remove("hidden")
    return
  }
  rememberGate(code)
  pingVisit().catch(() => {})
  // 只读口令（hzq）翻开后直接放映给她看；自己用编辑口令进来则回到封面，按需点"放映"
  const wantShow = new URLSearchParams(location.search).get("show") === "1" || !canWrite()
  if (!wantShow) {
    openTheBook()
    return
  }
  $("gate").classList.add("hidden")
  showSplash(true)
  await openShowFast()
}

const visitLive = { id: 0, start: 0, seen: 0, freeze: 0, uses: [], timer: 0, watch: false, events: [], sent: 0, evTimer: 0, sheetTitle: "", letters: new Set() }

// 这次来访里做过的具体操作（看了哪一页、读了哪封想你、视频看没看完、写/改/删……），最多 120 条
// kind：page open letter photo video show add edit del music dl；文字都是一句话
const VISIT_WRITE_KINDS = { add: 1, edit: 1, del: 1 }
function logVisit(kind, text) {
  const d = String(text || "").replace(/\s+/g, " ").trim().slice(0, 40)
  if (!d) return
  const last = visitLive.events[visitLive.events.length - 1]
  if (last && last.k === kind && last.d === d) return
  if (visitLive.events.length >= 120) {
    // 满了就挤掉最早的一条普通浏览；写入、修改、删除尽量留着
    const at = visitLive.events.findIndex((item) => !VISIT_WRITE_KINDS[item.k])
    visitLive.events.splice(at < 0 ? 0 : at, 1)
    visitLive.sent = Math.max(0, visitLive.sent - 1)
  }
  visitLive.events.push({ t: Math.round(Date.now() / 1000), k: kind, d })
  window.clearTimeout(visitLive.evTimer)
  visitLive.evTimer = window.setTimeout(() => sendVisitBeat(), 2500)
}

function visitNameOf(entry) {
  const own = entry ? ownTitle(entry) : ""
  const line = entry ? String(entry.body || "").replace(/<!--[\s\S]*?-->/g, "").split("\n").map((item) => item.trim()).find(Boolean) : ""
  return String(own || line || "无标题").slice(0, 12)
}

function visitEntryLabel(entry) {
  if (!entry) return "内容"
  if (isBgm(entry)) return "背景音乐"
  if (isBackdrop(entry)) return "背景图"
  if (isTovou(entry)) return "想你"
  return mediaFiles(entry).length ? "照片集" : "文字"
}

// 写入、修改、删除（统一从云端存取那一层经过）
if (window.Cloud) {
  Cloud.onChange = (kind, entry) => {
    const verb = kind === "add" ? "写下" : kind === "edit" ? "修改" : "删除"
    logVisit(kind, `${verb}${visitEntryLabel(entry)}「${visitNameOf(entry)}」`)
  }
}

// 读想你：哪一封在屏幕里停留了 1.5 秒以上，就算读了一次
let letterWatch = null
function watchLetters() {
  if (letterWatch) letterWatch.disconnect()
  letterWatch = null
  if (!("IntersectionObserver" in window)) return
  const nodes = document.querySelectorAll(".missive[data-eid]")
  if (!nodes.length) return
  const timers = new Map()
  letterWatch = new IntersectionObserver((records) => {
    records.forEach((r) => {
      const id = r.target.dataset.eid
      const seen = r.isIntersecting && (r.intersectionRatio >= 0.55 || r.intersectionRect.height >= window.innerHeight * 0.5)
      if (seen && !timers.has(id) && !visitLive.letters.has(id)) {
        timers.set(id, window.setTimeout(() => {
          timers.delete(id)
          visitLive.letters.add(id)
          logVisit("letter", `读想你「${visitNameOf(state.entries.find((item) => item.id === id))}」`)
        }, 1500))
      } else if (!seen && timers.has(id)) {
        window.clearTimeout(timers.get(id))
        timers.delete(id)
      }
    })
  }, { threshold: [0, 0.3, 0.55, 0.8] })
  nodes.forEach((node) => letterWatch.observe(node))
}

// 网页里自己打开的视频（带播放条的）：开始播放、播到结尾，各记一次；放映里的背景视频不算
// 说清楚是哪一类内容里的哪一个：想你「标题」/ 照片集「标题」，以及第几个
function visitWhere(entry) {
  if (!entry) return visitLive.sheetTitle ? `「${visitLive.sheetTitle}」` : ""
  return `${visitEntryLabel(entry)}「${visitNameOf(entry)}」`
}
function peekLogText(tile, index, n) {
  const isVideo = Boolean(tile && tile.file && String(tile.file.mime || "").startsWith("video/"))
  const where = visitWhere(tile && tile.entry)
  const nth = n > 1 ? `，第 ${index + 1}/${n} 个` : ""
  return `放大看${isVideo ? "视频" : "照片"}（${where || "未知位置"}${nth}）`
}
function videoWhere(video) {
  if (video && video.closest("#peek")) {
    const tile = state.sheetGallery[state.peek]
    if (tile) return visitWhere(tile.entry)
  }
  return visitLive.sheetTitle ? `「${visitLive.sheetTitle}」` : "页面里"
}
document.addEventListener("play", (event) => {
  const v = event.target
  if (!(v instanceof HTMLVideoElement) || !v.controls || v.closest(".show-root")) return
  logVisit("video", `播放视频（${videoWhere(v)}）`)
}, true)
document.addEventListener("ended", (event) => {
  const v = event.target
  if (!(v instanceof HTMLVideoElement) || !v.controls || v.closest(".show-root")) return
  logVisit("video", `看完视频（${videoWhere(v)}）`)
}, true)

function visitUseName(tab) {
  if (tab === "dates") return "纪念"
  if (tab === "toyou") return "想你"
  if (tab === "add") return "写下"
  if (tab === "us" || tab === "door") return "我们"
  return ""
}

function visitLived() {
  if (!visitLive.start) return 0
  const extra = visitLive.seen ? Date.now() - visitLive.seen : 0
  return Math.min(8 * 60 * 60 * 1000, visitLive.freeze + extra)
}

function pauseVisitClock() {
  if (!visitLive.seen) return
  visitLive.freeze += Date.now() - visitLive.seen
  visitLive.seen = 0
}

function resumeVisitClock() {
  visitLive.seen = Date.now()
}

function markVisitUse(name) {
  if (!name || visitLive.uses.includes(name)) return
  visitLive.uses.push(name)
  sendVisitBeat()
}

async function sendVisitBeat() {
  if (!visitLive.id || !window.Cloud || !Cloud.on() || !Cloud.key()) return
  try {
    const count = visitLive.events.length
    await Cloud.visit({
      visitId: visitLive.id,
      lasted: visitLived(),
      uses: visitLive.uses.slice(),
      events: count !== visitLive.sent ? visitLive.events.slice() : undefined,
      did: visitDeviceId()
    })
    visitLive.sent = count
  } catch (error) {}
}

function startVisitWatch() {
  if (visitLive.timer) window.clearInterval(visitLive.timer)
  visitLive.timer = window.setInterval(() => sendVisitBeat(), 20000)
  if (visitLive.watch) return
  visitLive.watch = true
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      pauseVisitClock()
      sendVisitBeat()
    } else resumeVisitClock()
  })
  window.addEventListener("pagehide", () => {
    pauseVisitClock()
    sendVisitBeat()
  })
}

async function pingVisit() {
  if (!window.Cloud || !Cloud.on() || !Cloud.key()) return
  try {
    const hello = { device: visitDeviceHint(), did: visitDeviceId() }
    let id = await Cloud.visit(hello)
    // 云端记下了这次来访，却偶尔没把编号带回来（编号 0）：没有编号，后面的"停留多久、用了什么"就没法记。
    // 同一台设备 15 秒内再问一次，云端会合并成同一条，并把编号给回来。
    if (!id) id = await Cloud.visit(hello)
    if (!id) return
    visitLive.id = id
    visitLive.start = Date.now()
    visitLive.seen = Date.now()
    visitLive.freeze = 0
    startVisitWatch()
    sendVisitBeat()
  } catch (error) {}
}

function onSheetClick(event) {
  const ipBtn = event.target.closest("[data-visit-ip]")
  if (ipBtn) {
    const ip = ipBtn.dataset.visitIp || ""
    visitFilter.ip = ip && ip === visitFilter.ip ? "" : ip
    paintVisitList()
    return
  }
  const rangeBtn = event.target.closest("[data-visit-range]")
  if (rangeBtn) {
    const range = rangeBtn.dataset.visitRange || "7d"
    visitFilter.range = range
    if (range !== "custom") {
      visitFilter.from = ""
      visitFilter.to = ""
      if ($("visit-from")) $("visit-from").value = ""
      if ($("visit-to")) $("visit-to").value = ""
    }
    paintVisitList()
    return
  }
  const whoBtn = event.target.closest("[data-visit-who]")
  if (whoBtn) {
    visitFilter.who = whoBtn.dataset.visitWho || ""
    paintVisitList()
    return
  }
  if (applyFoldToggle(event)) return
  if (event.target.closest("[data-act='close-peek']") || event.target.id === "peek") {
    closePeek()
    return
  }
  const step = event.target.closest("[data-album-step]")
  if (step) {
    stepAlbum(Number(step.dataset.albumStep))
    return
  }
  const peekBtn = event.target.closest("[data-peek]")
  if (peekBtn) {
    if (state.albumSwiped) {
      state.albumSwiped = false
      return
    }
    openPeek(Number(peekBtn.dataset.peek))
    return
  }
  if (event.target.closest("[data-act='toggle-more']")) {
    $("sheet-more")?.classList.toggle("hidden")
    return
  }
  if (event.target.closest("[data-act='edit-words']")) {
    beginSheetEdit()
    return
  }
  if (event.target.closest("[data-act='cancel-edit']")) {
    cancelSheetEdit()
    return
  }
  if (event.target.closest("[data-act='save-edit']")) {
    saveSheetEdit().catch((error) => {
      alert(error.message || "改字失败")
      const btn = document.querySelector("[data-act='save-edit']")
      if (btn) {
        btn.disabled = false
        btn.textContent = "改好了"
      }
    })
    return
  }
  if (event.target.id === "sheet" || event.target.closest("[data-act='close-sheet']")) {
    closeSheet()
    return
  }
  onMainClick(event)
}

function switchTab(tab) {
  if (tab === "her") tab = "us"
  if (tab === "add" && !canWrite()) return
  markVisitUse(visitUseName(tab))
  if (visitUseName(tab)) logVisit("page", `进入「${visitUseName(tab)}」`)
  let archive = ""
  let next = tab
  if (tab === "dates") {
    next = "us"
    archive = "dates"
  } else if (tab === "toyou") {
    next = "us"
    archive = "toyou"
  }
  const samePlace = next === state.tab && archive === (state.archive || "")
  if (samePlace && (state.tale.phase === "intro" || state.tale.phase === "play")) {
    finishTale()
    return
  }
  if (samePlace) return
  stopTaleTimer()
  closeSheet()
  if (next !== "add") clearDraft()
  const from = state.tab
  state.tab = next
  state.view = null
  state.dayKey = ""
  state.fileId = ""
  state.slide = 0
  if (next === "us") state.about = "us"
  state.archive = next === "us" ? archive : ""
  if (next === "us" && !archive) beginTale(next, from === "door")
  else state.tale = { book: "", phase: "wall", index: 0, scenes: [] }
  render()
}

async function onMainClick(event) {
  const tab = event.target.closest("[data-tab]")
  if (tab) return switchTab(tab.dataset.tab)
  const about = event.target.closest("[data-about]")
  if (about) {
    state.about = about.dataset.about
    state.about = "us"
    render()
    return
  }
  const drop = event.target.closest("[data-draft-remove]")
  if (drop) {
    removeDraft(Number(drop.dataset.draftRemove))
    render()
    return
  }
  const peekTovou = event.target.closest("[data-act='peek-toyou']")
  if (peekTovou) {
    openTovouPeek(peekTovou.dataset.id, peekTovou.dataset.i)
    return
  }
  const compose = event.target.closest("[data-compose]")
  if (compose) {
    const next = compose.dataset.compose
    if (next === "toyou") {
      if (state.archive !== "toyou") clearDraft()
      state.tab = "us"
      state.archive = "toyou"
      stopTaleTimer()
      state.tale = { book: "us", phase: "wall", index: 0, scenes: [] }
      render()
      $("t-body")?.focus()
      return
    }
    if (next !== "photo" && next !== "letter") clearDraft()
    state.compose = next
    if (state.compose === "photo") state.about = "us"
    if (state.tab !== "add") {
      state.tab = "add"
      state.archive = ""
      state.tale = { book: "", phase: "wall", index: 0, scenes: [] }
    }
    render()
    return
  }
  if (event.target.closest("[data-act='toggle-earlier']")) {
    state.openYears.earlier = !state.openYears.earlier
    render()
    return
  }
  const yearBtn = event.target.closest("[data-year]")
  if (yearBtn) {
    const year = Number(yearBtn.dataset.year)
    state.openYears[year] = !isYearOpen(year)
    render()
    return
  }
  const dayBtn = event.target.closest("[data-day]")
  if (dayBtn) {
    openDaySheet(dayBtn.dataset.day)
    return
  }
  if (applyFoldToggle(event)) return
  const open = event.target.closest("[data-open]")
  if (open) {
    openEntrySheet(open.dataset.open)
    return
  }
  if (event.target.id === "f-save") return canWrite() ? saveCompose() : null
  if (event.target.id === "t-save") return canWrite() ? saveTovou() : null
  const act = event.target.closest("[data-act]")
  if (!act) return
  if (act.dataset.act === "tale-go") {
    taleGo()
    return
  }
  if (act.dataset.act === "tale-next") {
    taleNext()
    return
  }
  if (act.dataset.act === "play-show") {
    startShow()
    return
  }
  if (act.dataset.act === "dl-show") {
    logVisit("dl", "点了下载刚才那一遍")
    // 微信里不能直接下载文件，提示换浏览器；其它浏览器走链接本身（文件带 attachment 头，会直接开始下载）
    if (/MicroMessenger/i.test(navigator.userAgent)) {
      event.preventDefault()
      alert("微信里不能直接下载。请点右上角“···”，选“在浏览器打开”，再点一次。")
    }
    return
  }
  if (act.dataset.act === "record-show") {
    startShow({ record: true })
    return
  }
  if (act.dataset.act === "relock") {
    lockTheBook()
    return
  }
  if (act.dataset.act === "skip-tale") {
    finishTale()
    return
  }
  if (act.dataset.act === "replay-tale") {
    beginTale("us", true)
    render()
    return
  }
  if (act.dataset.act === "open-yearbook") {
    state.archive = "year"
    stopTaleTimer()
    state.tale = { book: "us", phase: "wall", index: 0, scenes: [] }
    render()
    return
  }
  if (act.dataset.act === "open-dates") {
    stashForm()
    state.tab = "us"
    state.archive = "dates"
    stopTaleTimer()
    state.tale = { book: "us", phase: "wall", index: 0, scenes: [] }
    render()
    return
  }
  if (act.dataset.act === "open-toyou") {
    if (state.archive !== "toyou") clearDraft()
    state.tab = "us"
    state.archive = "toyou"
    stopTaleTimer()
    state.tale = { book: "us", phase: "wall", index: 0, scenes: [] }
    render()
    return
  }
  if (act.dataset.act === "open-recent") {
    openEntrySheet(act.dataset.id)
    return
  }
  if (act.dataset.act === "more-recent") {
    stashForm()
    state.recentShown += 6
    render()
    return
  }
  if (act.dataset.act === "edit-compose") {
    const entry = state.entries.find((item) => item.id === act.dataset.id)
    if (!entry) return
    const rawTitle = editTitleValue(entry)
    const overflow = rawTitle.length > TITLE_MAX ? rawTitle.slice(TITLE_MAX).trim() : ""
    clearDraft()
    state.editComposeId = entry.id
    state.draftTitle = rawTitle.slice(0, TITLE_MAX)
    state.draftBody = overflow && !(entry.body || "").includes(overflow)
      ? [overflow, entry.body || ""].filter(Boolean).join("\n\n")
      : (entry.body || "")
    state.keptFiles = mediaFiles(entry).slice(0, 9)
    render(true)
    $("f-title")?.focus()
    $("f-title")?.scrollIntoView({ block: "center", behavior: "smooth" })
    return
  }
  if (act.dataset.act === "cancel-edit-compose") {
    clearDraft()
    render(true)
    return
  }
  if (act.dataset.act === "edit-toyou") {
    const entry = state.entries.find((item) => item.id === act.dataset.id)
    if (!entry) return
    const rawTitle = editTitleValue(entry)
    const overflow = rawTitle.length > TITLE_MAX ? rawTitle.slice(TITLE_MAX).trim() : ""
    clearDraft()
    state.editTovouId = entry.id
    state.draftToyouTitle = rawTitle.slice(0, TITLE_MAX)
    state.draftBody = overflow && !(entry.body || "").includes(overflow)
      ? [overflow, entry.body || ""].filter(Boolean).join("\n\n")
      : (entry.body || "")
    state.keptFiles = mediaFiles(entry).filter((file) => file.mime.startsWith("image/")).slice(0, 9)
    render(true)
    $("t-title")?.focus()
    $("t-title")?.scrollIntoView({ block: "center", behavior: "smooth" })
    return
  }
  if (act.dataset.act === "cancel-edit-toyou") {
    clearDraft()
    render(true)
    return
  }
  if (act.dataset.act === "remove-kept") {
    stashForm()
    state.keptFiles.splice(Number(act.dataset.i), 1)
    render()
    return
  }
  if (act.dataset.act === "focus-toyou") {
    $("t-body")?.focus()
    $("t-body")?.scrollIntoView({ block: "center", behavior: "smooth" })
    return
  }
  if (act.dataset.act === "pick-quiet") {
    stashForm()
    const id = act.dataset.id
    if (state.draftDateId === id) {
      state.draftDateId = ""
    } else {
      state.draftDateId = id
      if (act.dataset.date) state.draftWhen = act.dataset.date
    }
    render()
    return
  }
  if (act.dataset.act === "close-archive") {
    state.archive = ""
    render()
    return
  }
  if (act.dataset.act === "yearbook-year") {
    state.yearbookYear = Number(act.dataset.year)
    render()
    return
  }
  if (act.dataset.act === "focus-add-date") {
    if (!canWrite()) return
    state.editDateId = ""
    render()
    $("a-title")?.focus()
    $("a-title")?.scrollIntoView({ block: "center", behavior: "smooth" })
    return
  }
  if (act.dataset.act === "edit-date") {
    if (!canWrite()) return
    if (act.dataset.id === "together") return
    state.editDateId = act.dataset.id || ""
    render()
    const item = findArchiveDate(state.editDateId)
    const dateEl = $("a-date")
    if (dateEl) dateEl.value = dateInputValue(item && item.date) || dateInputValue(item && item.dateLabel) || ""
    $("a-title")?.focus()
    $("a-date")?.scrollIntoView({ block: "center", behavior: "smooth" })
    return
  }
  if (act.dataset.act === "cancel-edit-date") {
    state.editDateId = ""
    render()
    return
  }
  if (act.dataset.act === "save-dates") {
    if (!canWrite()) return
    const profile = archiveData()
    const title = ($("a-title")?.value || "").trim()
    const date = $("a-date")?.value || ""
    const yearly = !!$("a-yearly")?.checked
    let dates = profile.dates.slice()
    if (title && date) {
      const kind = yearly ? "anniversary" : "custom"
      if (state.editDateId) {
        dates = dates.map((item) => (item.id === state.editDateId || item.date === state.editDateId)
          ? { ...item, title, date, yearly, kind }
          : item)
        state.editDateId = ""
      } else {
        dates.push({
          id: uid("d"),
          title: title || "纪念日",
          date,
          yearly,
          kind
        })
      }
    }
    try {
      await saveArchive({ togetherSince: profile.togetherSince, dates })
      render()
    } catch (error) {
      alert(error.message || "没能记下这个日子")
    }
    return
  }
  if (act.dataset.act === "remove-date") {
    if (!canWrite()) return
    const profile = archiveData()
    try {
      await saveArchive({
        togetherSince: profile.togetherSince,
        dates: profile.dates.filter((item) => (item.id || item.date) !== act.dataset.id)
      })
      render()
    } catch (error) {
      alert(error.message || "没能去掉")
    }
    return
  }
  if (!canWrite() && ["edit-words", "use-backdrop", "clear-backdrop", "pick-bgm", "remove-bgm", "clear-bgm", "delete", "clear-demo", "clear", "save-edit", "demo", "edit-date", "remove-date", "save-dates", "focus-add-date", "cancel-edit-date", "edit-toyou", "cancel-edit-toyou", "remove-kept", "edit-compose", "cancel-edit-compose"].includes(act.dataset.act)) return
  if (act.dataset.act === "back" || act.dataset.act === "close-sheet") {
    closeSheet()
    return
  }
  if (act.dataset.act === "use-backdrop") {
    const tile = state.sheetGallery[albumIndex()]
    const file = tile && tile.file && tile.file.mime.startsWith("image/") ? tile.file : null
    if (!file) return alert("这一页不是照片")
    try {
      await openBackdropCrop(file)
    } catch (error) {
      alert(error.message || "打不开这张照片")
    }
    return
  }
  if (act.dataset.act === "clear-backdrop") {
    try {
      await clearBackdrop()
      render()
    } catch (error) {
      alert(error.message || "还原底色失败")
    }
    return
  }
  if (act.dataset.act === "pick-bgm") {
    const input = $("f-bgm")
    if (!input) return
    const status = $("bgm-status")
    if (status) {
      status.classList.remove("hidden")
      status.textContent = "可一次选多首。若只看到音乐库是空的，改选「文件」或「下载」。"
    }
    input.value = ""
    input.click()
    return
  }
  if (act.dataset.act === "play-bgm") {
    selectBgm(act.dataset.id)
    render()
    return
  }
  if (act.dataset.act === "default-bgm") {
    try {
      await setBgmDefault(act.dataset.id)
      render()
    } catch (error) {
      alert(error.message || "设置失败")
    }
    return
  }
  if (act.dataset.act === "remove-bgm") {
    try {
      await removeBgmTrack(act.dataset.id)
      render()
    } catch (error) {
      alert(error.message || "去掉这首失败")
    }
    return
  }
  if (act.dataset.act === "clear-bgm") {
    try {
      await clearBgm()
      render()
    } catch (error) {
      alert(error.message || "还原音乐失败")
    }
    return
  }
  if (act.dataset.act === "delete") {
    if (!confirm(Cloud.on() ? "删除后所有打开这个网站的人都看不到这条。" : "删除后只从这台浏览器里去掉。")) return
    try {
      ;(act.dataset.id ? [act.dataset.id] : []).forEach((id) => {
        const entry = state.entries.find((item) => item.id === id)
        ;(entry?.files || []).forEach((file) => urlCache.delete(file.id))
      })
      const target = state.entries.find((item) => item.id === act.dataset.id)
      if (Cloud.on()) await Cloud.remove(target)
      else await deleteEntry(act.dataset.id)
      await loadAll()
      closeSheet()
      render()
    } catch (error) {
      alert(error.message || "删除失败")
    }
    return
  }
  if (act.dataset.act === "demo" || act.dataset.act === "clear-demo") return
  if (act.dataset.act === "clear") {
    if (!confirm(Cloud.on() ? "将清空云端全部点滴，所有人都看不到。" : "将清空这台浏览器里的全部点滴。")) return
    try {
      for (const entry of state.entries) {
        if (Cloud.on()) await Cloud.remove(entry)
        else await deleteEntry(entry.id)
      }
      urlCache.forEach((url) => URL.revokeObjectURL(url))
      urlCache.clear()
      await loadAll()
      render()
    } catch (error) {
      alert(error.message || "清空失败")
    }
  }
}

async function onMainChange(event) {
  const input = event.target
  if (input.id === "f-bgm" && input.files?.length) {
    if (!canWrite()) return alert("这本册子现在只能看，换音乐请用可写口令进去")
    const status = $("bgm-status")
    const pick = document.querySelector("[data-act='pick-bgm']")
    const pickLabel = bgmFiles(bgmEntry()).length ? "再加一首" : "放入背景音乐"
    try {
      const files = (await filesFromInput(input.files)).filter(isOwnMp3)
      if (!files.length) return alert("请选 MP3 文件。若在夸克网盘里，请先下载到手机后再选。")
      if (status) {
        status.classList.remove("hidden")
        status.textContent = files.length === 1 ? `正在上传 ${files[0].name}…` : `正在上传 ${files.length} 首…`
      }
      if (pick) {
        pick.disabled = true
        pick.textContent = "正在上传…"
      }
      await saveBgm(files)
      render()
    } catch (error) {
      input.value = ""
      if (pick) {
        pick.disabled = false
        pick.textContent = pickLabel
      }
      if (status) {
        status.classList.remove("hidden")
        status.textContent = error.message || "背景音乐上传失败"
      }
      alert(error.message || "背景音乐上传失败")
    }
    return
  }
  if (input.id === "f-backdrop" && input.files?.[0]) {
    if (!canWrite()) return
    try {
      const files = await filesFromInput(input.files)
      input.value = ""
      await openBackdropCrop(files[0])
    } catch (error) {
      input.value = ""
      alert(error.message || "打不开这张照片")
    }
    return
  }
  if (input.id === "f-chatfile" && input.files?.[0]) {
    if (!canWrite()) return
    const file = input.files[0]
    const text = await file.text()
    input.value = ""
    state.draftBody = [state.draftBody, text].filter(Boolean).join("\n\n").slice(0, BODY_MAX)
    if (!state.draftTitle) state.draftTitle = file.name.replace(/\.\w+$/, "").slice(0, TITLE_MAX)
    render()
    return
  }
  if ((input.id === "f-files" || input.id === "f-camera" || input.id === "t-files") && input.files?.length) {
    const max = (input.id === "t-files" || input.id === "f-files") ? Math.max(0, 9 - (state.keptFiles || []).length) : undefined
    addDraftFiles(input.files, max)
    input.value = ""
    render()
  }
}

async function saveTovou() {
  if (!canWrite()) return
  stashForm()
  const body = (state.draftBody || "").trim().slice(0, BODY_MAX)
  const title = (state.draftToyouTitle || "").trim().slice(0, TITLE_MAX) || "想你"
  const prev = state.editTovouId ? state.entries.find((item) => item.id === state.editTovouId) : null
  const btn = $("t-save")
  if (btn) {
    if (btn.disabled) return
    btn.disabled = true
    btn.textContent = "正在准备…"
  }
  const added = await filesFromInput(state.draftFiles, { thumbs: true })
  const files = [...(state.keptFiles || []), ...added].slice(0, 9)
  if (!body && !files.length) {
    if (btn) {
      btn.disabled = false
      btn.textContent = prev ? "改好了" : "发表"
    }
    return alert("先写一句，或放一张照片")
  }
  const now = Date.now()
  if (btn) btn.textContent = Cloud.on() ? "正在上传…" : "正在保存…"
  try {
    await persistEntry({
      id: prev ? prev.id : uid("e"),
      objectId: prev?.objectId,
      type: "toyou",
      title,
      body,
      who: "words",
      dated: prev ? prev.dated : false,
      dateId: prev ? (prev.dateId || "") : "",
      happenedAt: prev ? (prev.happenedAt || prev.createdAt || now) : now,
      createdAt: prev ? (prev.createdAt || prev.happenedAt || now) : now,
      files
    })
    await loadAll()
    clearDraft()
    state.tab = "us"
    state.archive = "toyou"
    stopTaleTimer()
    state.tale = { book: "us", phase: "wall", index: 0, scenes: [] }
    render(true)
    flashNote(prev ? "已改好" : "已发表")
  } catch (error) {
    alert(error.message || "没能放进想你")
    if (btn) {
      btn.disabled = false
      btn.textContent = prev ? "改好了" : "发表"
    }
  }
}

async function saveCompose() {
  state.compose = "photo"
  stashForm()
  const title = (state.draftTitle || "").trim().slice(0, TITLE_MAX) || "照片集"
  const body = (state.draftBody || "").trim().slice(0, BODY_MAX)
  const prev = state.editComposeId ? state.entries.find((item) => item.id === state.editComposeId) : null
  const idleLabel = prev ? "改好了" : "放进我们的册子"
  const btn = $("f-save")
  if (btn) {
    if (btn.disabled) return
    btn.disabled = true
    btn.textContent = "正在准备…"
  }
  const added = await filesFromInput(state.draftFiles, { thumbs: true })
  // 改旧的这一组时：留下的、新加的照片放在一起；信件之类的非照片文件原样保留
  const others = prev ? (prev.files || []).filter((file) => !(file.mime.startsWith("image/") || file.mime.startsWith("video/"))) : []
  const media = [...(state.keptFiles || []), ...added].slice(0, 9)
  const files = prev ? [...others, ...media] : media
  if (!files.some((file) => file.mime.startsWith("image/") || file.mime.startsWith("video/"))) {
    if (btn) {
      btn.disabled = false
      btn.textContent = idleLabel
    }
    return alert("请先放入照片或视频")
  }
  const now = Date.now()
  const entry = {
    id: prev ? prev.id : uid("e"),
    objectId: prev?.objectId,
    type: prev ? prev.type : "photo",
    title,
    body,
    who: prev ? (prev.who || "us") : "us",
    dated: prev ? prev.dated : false,
    dateId: prev ? (prev.dateId || "") : "",
    happenedAt: prev ? (prev.happenedAt || prev.createdAt || now) : now,
    createdAt: prev ? (prev.createdAt || prev.happenedAt || now) : now,
    files
  }
  if (btn) btn.textContent = Cloud.on() ? "正在上传…" : "正在保存…"
  try {
    const saved = await persistEntry(entry)
    await loadAll()
    clearDraft()
    if (prev) {
      render(true)
      flashNote("已改好")
      return
    }
    state.tab = "us"
    state.about = "us"
    state.archive = ""
    stopTaleTimer()
    state.tale = { book: state.tab, phase: "wall", index: 0, scenes: [] }
    render(true)
    if (saved) openEntrySheet(saved.id)
  } catch (error) {
    alert(error.message || "保存失败")
    if (btn) {
      btn.disabled = false
      btn.textContent = idleLabel
    }
  }
}

async function runSelfTest() {
  rememberGate("heziqing")
  $("gate")?.classList.add("hidden")
  $("app")?.classList.remove("hidden")
  await putEntry({
    id: uid("e"),
    type: "note",
    title: "自测纪念日",
    body: "我们的点滴自测通过",
    happenedAt: Date.now(),
    createdAt: Date.now(),
    files: []
  })
  await loadAll()
  const ok = state.entries.some((item) => item.title === "自测纪念日")
  const text = `${ok ? "SELFTEST_OK" : "SELFTEST_FAIL"} entries=${state.entries.length}`
  document.title = text
  document.body.insertAdjacentHTML("afterbegin", `<pre id="selftest-result">${text}</pre>`)
  switchTab("us")
}

async function sampleFile(name, mime) {
  const res = await fetch(`./samples/${name}`)
  if (!res.ok) throw new Error(`缺少示例文件 ${name}`)
  const blob = await res.blob()
  return {
    id: uid("f"),
    name,
    mime: mime || blob.type || "application/octet-stream",
    blob
  }
}

function sampleRef(name, mime) {
  return {
    id: uid("f"),
    name,
    mime,
    url: `./samples/${name}`
  }
}

function daysAgo(days, hour) {
  const date = new Date()
  date.setDate(date.getDate() - days)
  date.setHours(hour ?? 20, 18, 0, 0)
  return date.getTime()
}

async function loadDemo() {
  if (state.entries.some((item) => item.demo)) {
    alert("示例已经在故事里了，可先清空再载入。")
    return
  }
  const mountain = sampleRef("mountain.jpg", "image/jpeg")
  const river = sampleRef("river.jpg", "image/jpeg")
  const seaside = sampleRef("seaside.png", "image/png")
  const coffee = sampleRef("coffee.png", "image/png")
  const food = sampleRef("food.jpg", "image/jpeg")
  const night = sampleRef("night.jpg", "image/jpeg")
  const envelope = sampleRef("envelope.png", "image/png")
  const pdf = sampleRef("letter.pdf", "application/pdf")
  const samples = [
    {
      type: "note",
      title: "相识第 1 天",
      body: "图书馆关门的时候下了小雨。伞只有一把，后来谁也没再提这件事。",
      happenedAt: daysAgo(120, 21)
    },
    {
      type: "chat",
      title: "深夜闲聊",
      body: "她：还没睡？\n我：在改一份明天要交的东西。\n她：那我陪你一会儿。\n我：不用，你早点睡。\n她：我看着你写完再睡。\n我：……好。\n她：写完了喊我。\n我：嗯。",
      happenedAt: daysAgo(96, 23)
    },
    {
      type: "photo",
      title: "第一次出门",
      body: "走错了两次路，最后在江边把风筝线绕到一起。",
      happenedAt: daysAgo(80, 15),
      files: [mountain, river]
    },
    {
      type: "chat",
      title: "关于晚饭",
      body: "我：今晚想吃什么？\n她：随便。\n我：那火锅？\n她：不要。\n我：米线？\n她：不要。\n我：那你说。\n她：你再猜。\n我：那家咖啡店下面的面。\n她：对。",
      happenedAt: daysAgo(52, 18)
    },
    {
      type: "photo",
      title: "海边的下午",
      body: "风很大，话说到一半就被吹走了。椅子是空的，人就站在旁边。",
      happenedAt: daysAgo(36, 16),
      files: [seaside, coffee]
    },
    {
      type: "photo",
      title: "一顿普通的晚饭",
      body: "没有纪念日。就是那天刚好都有空。",
      happenedAt: daysAgo(18, 19),
      files: [food, night]
    },
    {
      type: "letter",
      title: "一封没有寄出的信",
      body: "给你：\n\n后来我想，那天晚上的路灯其实并不亮，只是你走在旁边，整条街都像被点着了。\n没有要你回信。把这一页留下，就够了。\n\n—— 写于相识第 100 天",
      happenedAt: daysAgo(7, 22),
      files: [envelope, pdf]
    }
  ]
  for (const item of samples) {
    await persistEntry({
      id: uid("e"),
      demo: true,
      files: item.files || [],
      createdAt: Date.now(),
      ...item
    })
  }
  await loadAll()
  state.tab = "door"
  state.view = null
  render()
}

function shouldSelfTest() {
  return window.FORCE_SELFTEST === true || new URLSearchParams(location.search).get("selftest") === "1"
}

// 数据读取：只读一次，口令输入得比数据到得早时，先等它读完（读失败则再试一次）
let dataLoaded = false
let dataLoading = null
function ensureLoaded() {
  if (dataLoaded) return Promise.resolve()
  if (!dataLoading) {
    dataLoading = loadAll()
      .then(() => { dataLoaded = true })
      .finally(() => { dataLoading = null })
  }
  return dataLoading
}

async function boot() {
  bindEvents()
  const selftest = shouldSelfTest()
  // 已经放行、而且这次要直接放映：先盖上幕布，口令页和主界面都不闪
  const q0 = new URLSearchParams(location.search)
  const showAtBoot = !selftest && q0.get("export") !== "1" && gateOpen() &&
    (q0.get("show") === "1" || (!canWrite() && !sessionStorage.getItem("om_show_seen")))
  if (showAtBoot) {
    $("gate").classList.add("hidden")
    showSplash(true)
    pingVisit().catch(() => {})
    await openShowFast()
    return
  }
  try {
    await ensureLoaded()
    if (gateOpen()) await pingVisit()
  } catch (error) {
    if (selftest) {
      document.title = `SELFTEST_FAIL load ${error.message}`
      return
    }
    if (Cloud.on()) {
      alert(`云端读取失败：${error.message || "请检查云函数是否可用"}`)
    }
  }
  if (selftest) {
    try {
      await runSelfTest()
    } catch (error) {
      document.title = `SELFTEST_FAIL ${error.message}`
    }
    return
  }
  const query = new URLSearchParams(location.search)
  if (query.get("export") === "1" && gateOpen()) {
    $("gate").classList.add("hidden")
    startShowExport()
    return
  }
  // 口令是在读取期间输入的、已经直接进放映了：别再把主界面渲染出来（会和放映抢网络）
  if (showHandle || !$("show-splash").classList.contains("hidden")) return
  if (gateOpen()) {
    $("gate").classList.add("hidden")
    $("app").classList.remove("hidden")
    startBgm()
  }
  render()
}

boot()

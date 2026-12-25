const EDIT_KEY = "heziqing"
const PAGE_SIZE = 20
let cache = []
let filter = { q: "", who: "", ip: "", sig: "", did: "", range: "7d", from: "", to: "" }
let page = 1
let timer = 0

function $(id) {
  return document.getElementById(id)
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

function pad(n) {
  return String(n).padStart(2, "0")
}

function formatStamp(stamp) {
  const date = new Date(Number(stamp || 0))
  if (!stamp || Number.isNaN(date.getTime())) return ""
  const now = new Date()
  const hm = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  const md = `${date.getMonth() + 1}月${date.getDate()}日`
  if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()) {
    return `今天 ${hm}`
  }
  if (date.getFullYear() === now.getFullYear()) return `${md} ${hm}`
  return `${date.getFullYear()}年${md} ${hm}`
}

function dayLabel(stamp) {
  const date = new Date(Number(stamp || 0))
  if (!stamp || Number.isNaN(date.getTime())) return ""
  const now = new Date()
  if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()) return "今天"
  if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日`
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`
}

function didOf(item) {
  return String(item.did || item.DID || "").trim()
}

function didLine(item) {
  const id = didOf(item)
  return id ? `设备号 ${id}` : "设备号 无"
}

function lastedLabel(ms) {
  const sec = Math.round(Number(ms || 0) / 1000)
  if (!sec) return "时长未知"
  if (sec < 60) return `${sec}秒`
  const min = Math.floor(sec / 60)
  const rest = sec % 60
  if (min < 60) return rest ? `${min}分${rest}秒` : `${min}分钟`
  return `${Math.floor(min / 60)}小时${min % 60}分`
}

function usesLabel(item) {
  const text = String(item.uses || "").split(/[,，]/).map((part) => part.trim()).filter(Boolean)
  return text.length ? text.join(" / ") : "还没记下用过什么"
}

function opsHtml(item) {
  const list = Array.isArray(item.events) ? item.events : []
  if (!list.length) return ""
  const hot = list.filter((e) => e.k === "add" || e.k === "edit" || e.k === "del").length
  const clock = (t) => {
    const d = new Date(Number(t) * 1000)
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  }
  return `<details class="ops">
    <summary>操作明细（${list.length} 项${hot ? ` · 含改动 ${hot} 项` : ""}）</summary>
    <ol class="ops-list">${list.map((e) => `<li class="ops-${escapeHtml(e.k)}"><time>${clock(e.t)}</time><span>${escapeHtml(e.d)}</span></li>`).join("")}</ol>
  </details>`
}

function deviceOf(item) {
  if (item.device) return String(item.device)
  const text = String(item.ua || "")
  const wechat = /MicroMessenger|WeChat|Weixin/i.test(text)
  const harmony = text.match(/OpenHarmony[/\s]?([\d.]+)?/i) || text.match(/HarmonyOS[/\s]?([\d.]+)?/i)
  let kind = "未知设备"
  if (/iPhone/i.test(text)) kind = "iPhone"
  else if (/iPad/i.test(text)) kind = "iPad"
  else if (harmony) kind = harmony[1] ? `鸿蒙 ${String(harmony[1]).split(".")[0]} 手机` : "鸿蒙手机"
  else if (/Android/i.test(text)) kind = "安卓手机"
  else if (/Windows/i.test(text)) kind = "Windows 电脑"
  else if (/Macintosh|Mac OS X/i.test(text)) kind = "Mac"
  else if (/Phone|Mobile/i.test(text)) kind = "手机"
  else if (/Linux|CrOS/i.test(text)) kind = "电脑"
  return wechat ? `${kind} · 微信` : kind
}

function whoLabel(who) {
  if (who === "edit") return "能改"
  if (who === "view") return "只能看"
  return "未知"
}

function ispOf(isp) {
  const text = String(isp || "")
  const local = text.match(/(上海|广东|浙江|江苏|北京|重庆|四川|湖北|湖南|河南|山东|福建|安徽|江西|广西|云南|贵州|海南|辽宁|吉林|黑龙江|山西|陕西|甘肃|青海|宁夏|西藏|新疆|内蒙古|天津|河北)(移动|联通|电信)/)
  if (local) return local[0]
  if (/移动|Mobile/i.test(text)) return "中国移动"
  if (/联通|Unicom/i.test(text)) return "中国联通"
  if (/电信|Telecom/i.test(text)) return "中国电信"
  return text
}

function placeOf(item) {
  const region = String(item.region || "").trim()
  const city = String(item.city || "").trim()
  let place = ""
  if (!region && !city) place = "归属未知"
  else if (city === "新加坡" || region === "新加坡") place = "新加坡"
  else if (!city || city === region || region.includes(city.replace(/[市区县]$/, ""))) place = region
  else place = `${region} · ${city}`
  const phone = /手机|iPhone|iPad|安卓|鸿蒙/.test(deviceOf(item))
  if (phone && /移动|联通|电信|Mobile|Unicom|Telecom/i.test(item.isp || "") && place !== "归属未知") return `约${place}`
  return place
}

function rangeStart(range) {
  const now = new Date()
  if (range === "today") {
    now.setHours(0, 0, 0, 0)
    return now.getTime()
  }
  if (range === "3d") return Date.now() - 3 * 24 * 60 * 60 * 1000
  if (range === "7d") return Date.now() - 7 * 24 * 60 * 60 * 1000
  return 0
}

function inRange(item) {
  const at = Number(item.at || 0)
  if (filter.range === "custom") {
    const from = filter.from ? new Date(`${filter.from}T00:00:00`).getTime() : 0
    const to = filter.to ? new Date(`${filter.to}T23:59:59`).getTime() : 0
    if (from && at < from) return false
    if (to && at > to) return false
    return true
  }
  const start = rangeStart(filter.range)
  return !start || at >= start
}

function blobOf(item) {
  return [item.ip, item.region, item.city, item.isp, whoLabel(item.who), deviceOf(item), placeOf(item), item.did, item.uses].join(" ").toLowerCase()
}

function roster() {
  const q = filter.q.trim().toLowerCase()
  return cache.filter((item) => {
    if (filter.who && item.who !== filter.who) return false
    if (!inRange(item)) return false
    if (q && !blobOf(item).includes(q)) return false
    return true
  })
}

function screenOf(item) {
  const found = String(deviceOf(item) || "").match(/(\d+)[x×](\d+)/)
  return found ? `${found[1]}×${found[2]}` : ""
}

function sigOf(item) {
  const screen = screenOf(item)
  const kind = String(deviceOf(item) || "").replace(/\s*·\s*\d+[x×]\d+/, "").trim()
  if (screen) return `${kind}|${screen}`
  return `ip:${item.ip || "none"}`
}

function personKey(item) {
  const id = didOf(item)
  if (id) return `did:${id}`
  return `sig:${sigOf(item)}`
}

function rows() {
  return roster().filter((item) => {
    if (filter.did && item.did !== filter.did) return false
    if (filter.ip && item.ip !== filter.ip) return false
    if (filter.sig && !filter.did && sigOf(item) !== filter.sig) return false
    return true
  })
}

function peopleOf(list) {
  const map = new Map()
  list.forEach((item) => {
    const key = personKey(item)
    let group = map.get(key)
    if (!group) {
      group = { key, did: didOf(item), sig: sigOf(item), last: item, count: 0, whos: new Set(), ips: new Set() }
      map.set(key, group)
    }
    group.count += 1
    if (item.who) group.whos.add(item.who)
    if (item.ip) group.ips.add(item.ip)
    if (Number(item.at || 0) > Number(group.last.at || 0)) group.last = item
  })
  return Array.from(map.values())
}

function resetPage() {
  page = 1
}

function dayKey(stamp) {
  const date = new Date(Number(stamp || 0))
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function dayBarsHtml(list) {
  const counts = new Map()
  list.forEach((item) => {
    const key = dayKey(item.at)
    counts.set(key, (counts.get(key) || 0) + 1)
  })
  const keys = Array.from(counts.keys()).sort()
  if (keys.length < 2) return ""
  const max = Math.max(...counts.values(), 1)
  const shown = keys.slice(-14)
  return `<div class="days">${shown.map((key) => {
    const count = counts.get(key) || 0
    const label = `${Number(key.slice(5, 7))} / ${Number(key.slice(8, 10))}`
    const height = Math.max(6, Math.round((count / max) * 52))
    return `<div class="day-col${count ? " on" : ""}" title="${escapeHtml(key)} ${count}次">
      <i class="day-bar" style="height:${height}px"></i>
      <span>${label}</span>
    </div>`
  }).join("")}</div>`
}

function paint() {
  const list = roster()
  const shown = rows()
  const groups = peopleOf(list)
  const ips = new Set(list.map((item) => item.ip).filter(Boolean))
  const views = list.filter((item) => item.who === "view").length
  const edits = list.filter((item) => item.who === "edit").length
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE))
  if (page > pages) page = pages
  if (page < 1) page = 1
  const start = (page - 1) * PAGE_SIZE
  const slice = shown.slice(start, start + PAGE_SIZE)
  $("dates").classList.toggle("hidden", filter.range !== "custom")
  $("stats").innerHTML = `
    <div class="stat"><em>次数</em><b>${list.length}</b></div>
    <div class="stat"><em>出口</em><b>${ips.size}</b></div>
    <div class="stat"><em>只能看</em><b>${views}</b></div>
    <div class="stat"><em>能改</em><b>${edits}</b></div>
  `
  $("people").innerHTML = groups.length
    ? groups.map((group) => {
      const on = (group.did && filter.did === group.did) || (!group.did && filter.sig && filter.sig === group.sig)
      const last = group.last
      const who = Array.from(group.whos).map(whoLabel).join(" / ")
      const ipCount = group.ips.size
      const known = !!group.did
      const hint = known
        ? (ipCount > 1 ? `${ipCount} 个出口` : "同一台")
        : (ipCount > 1 ? `${ipCount} 个出口 · 尚无设备号` : "尚无设备号")
      const attr = known ? `data-did="${escapeHtml(group.did)}"` : `data-sig="${escapeHtml(group.sig)}"`
      return `<button type="button" class="person${on ? " on" : ""}" ${attr}>
        <span class="person-top"><b>${escapeHtml(deviceOf(last))}</b><em>${group.count}次</em></span>
        <span>${escapeHtml(placeOf(last))}${who ? ` · ${escapeHtml(who)}` : ""}</span>
        <span class="did-line">${escapeHtml(didLine(last))}</span>
        <span class="ip">${escapeHtml(hint)} · ${escapeHtml(formatStamp(last.at))}</span>
      </button>`
    }).join("")
    : `<p class="muted">这段时间没有来访。</p>`

  let html = dayBarsHtml(shown)
  if (!shown.length) html += `<p class="muted">没有符合的记录。</p>`
  else {
    let last = ""
    html += slice.map((item) => {
      const day = dayLabel(item.at)
      const head = day && day !== last ? `<p class="day">${escapeHtml(day)}</p>` : ""
      last = day
      return `${head}<article class="row is-${escapeHtml(item.who || "unknown")}">
        <div class="row-top"><b>${escapeHtml(formatStamp(item.at))}</b><span class="who">${escapeHtml(whoLabel(item.who))}</span></div>
        <div>${escapeHtml(deviceOf(item))} · ${escapeHtml(placeOf(item))}</div>
        <span class="did-line">${escapeHtml(didLine(item))}</span>
        <span class="stay">${escapeHtml(lastedLabel(item.lasted))} · ${escapeHtml(usesLabel(item))}</span>
        ${opsHtml(item)}
        <button type="button" class="ip" data-ip="${escapeHtml(item.ip || "")}">${escapeHtml(item.ip || "没有IP")}${ispOf(item.isp) ? ` · ${escapeHtml(ispOf(item.isp))}` : ""}</button>
      </article>`
    }).join("")
  }
  $("list").innerHTML = html
  const pager = $("pager")
  if (pager) {
    pager.innerHTML = shown.length
      ? `<span>${start + 1}-${Math.min(shown.length, start + PAGE_SIZE)} / ${shown.length} 次 · 第 ${page} / ${pages} 页</span>
        <span class="pager-btns">
          <button type="button" class="chip" data-page="prev"${page <= 1 ? " disabled" : ""}>上一页</button>
          <button type="button" class="chip" data-page="next"${page >= pages ? " disabled" : ""}>下一页</button>
        </span>`
      : ""
  }
  document.querySelectorAll("[data-range]").forEach((btn) => {
    btn.classList.toggle("on", btn.dataset.range === filter.range)
  })
  document.querySelectorAll("[data-who]").forEach((btn) => {
    btn.classList.toggle("on", (btn.dataset.who || "") === filter.who)
  })
}

async function load() {
  if (!window.Cloud || !Cloud.on()) {
    $("people").innerHTML = `<p class="muted">现在连的不是云端。</p>`
    return
  }
  $("updated").textContent = "读取中…"
  try {
    cache = await Cloud.visits()
    $("updated").textContent = `刚才 ${pad(new Date().getHours())}:${pad(new Date().getMinutes())}`
    paint()
  } catch (error) {
    $("updated").textContent = error.message || "读不到"
    $("people").innerHTML = `<p class="muted">${escapeHtml(error.message || "暂时读不到。")}</p>`
  }
}

function openPanel() {
  $("gate").classList.add("hidden")
  $("panel").classList.remove("hidden")
  load()
  window.clearInterval(timer)
  timer = window.setInterval(load, 60000)
}

function unlock() {
  const code = $("gate-input").value.trim().toLowerCase()
  if (code !== EDIT_KEY) {
    $("gate-error").classList.remove("hidden")
    return
  }
  sessionStorage.setItem("om_key", code)
  sessionStorage.setItem("om_ok", code)
  openPanel()
}

$("gate-btn").addEventListener("click", unlock)
$("gate-input").addEventListener("keydown", (event) => {
  if (event.key === "Enter") unlock()
})
$("refresh").addEventListener("click", load)
$("q").addEventListener("input", (event) => {
  filter.q = event.target.value || ""
  resetPage()
  paint()
})
$("from").addEventListener("change", () => {
  filter.from = $("from").value || ""
  filter.range = "custom"
  resetPage()
  paint()
})
$("to").addEventListener("change", () => {
  filter.to = $("to").value || ""
  filter.range = "custom"
  resetPage()
  paint()
})
document.addEventListener("click", (event) => {
  const turn = event.target.closest("[data-page]")
  if (turn) {
    if (turn.disabled) return
    page += turn.dataset.page === "next" ? 1 : -1
    paint()
    $("list")?.scrollTo(0, 0)
    return
  }
  const range = event.target.closest("[data-range]")
  if (range) {
    filter.range = range.dataset.range || "7d"
    if (filter.range !== "custom") {
      filter.from = ""
      filter.to = ""
      $("from").value = ""
      $("to").value = ""
    }
    resetPage()
    paint()
    return
  }
  const who = event.target.closest("[data-who]")
  if (who) {
    filter.who = who.dataset.who || ""
    resetPage()
    paint()
    return
  }
  const did = event.target.closest("[data-did]")
  if (did) {
    const value = did.dataset.did || ""
    filter.did = value && value === filter.did ? "" : value
    filter.sig = ""
    filter.ip = ""
    resetPage()
    paint()
    return
  }
  const sig = event.target.closest("[data-sig]")
  if (sig) {
    const value = sig.dataset.sig || ""
    filter.sig = value && value === filter.sig ? "" : value
    filter.did = ""
    filter.ip = ""
    resetPage()
    paint()
    return
  }
  const ip = event.target.closest("[data-ip]")
  if (ip) {
    const value = ip.dataset.ip || ""
    filter.ip = value && value === filter.ip ? "" : value
    filter.sig = ""
    filter.did = ""
    resetPage()
    paint()
  }
})

if (window.Cloud && Cloud.key() === EDIT_KEY) openPanel()

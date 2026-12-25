const crypto = require("crypto")
const COS = require("cos-nodejs-sdk-v5")
const tencentcloud = require("tencentcloud-sdk-nodejs-tcb")
const cloudbase = require("@cloudbase/node-sdk")

const TcbClient = tencentcloud.tcb.v20180608.Client
const ENV_ID = process.env.TCB_ENV || process.env.SCF_NAMESPACE || "ziqinghuiyilu-d0gzmlqwm75797fd9"
const EDIT_KEY = "heziqing"
const VIEW_KEY = "hzq"

const app = cloudbase.init({
  env: cloudbase.SYMBOL_CURRENT_ENV
})

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Moments-Key",
  "Content-Type": "application/json"
}

function ok(data) {
  return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, ...data }) }
}

function fail(message, statusCode) {
  return { statusCode: statusCode || 400, headers: cors, body: JSON.stringify({ ok: false, error: message }) }
}

function parseBody(event) {
  if (event && event.action) return event
  let raw = event && event.body
  if (raw == null) return event || {}
  if (event.isBase64Encoded && typeof raw === "string") {
    raw = Buffer.from(raw, "base64").toString("utf8")
  }
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw || "{}")
    } catch (error) {
      return {}
    }
  }
  return raw
}

function header(event, name) {
  const headers = event.headers || {}
  const target = name.toLowerCase()
  const found = Object.keys(headers).find((item) => item.toLowerCase() === target)
  return found ? headers[found] : ""
}

function visitorIp(event) {
  const xff = String(header(event, "x-forwarded-for") || header(event, "x-real-ip") || header(event, "x-client-ip") || "")
  const first = xff.split(",")[0].trim()
  if (first) return first.slice(0, 80)
  const ctx = event.requestContext || {}
  const http = ctx.http || ctx.identity || {}
  return String(http.sourceIp || http.sourceIP || ctx.sourceIp || "").slice(0, 80)
}

function visitorUa(event) {
  return String(header(event, "user-agent") || "").slice(0, 240)
}

let visitsReady = false
async function ensureVisitsTable() {
  if (visitsReady) return
  await runSql(`CREATE TABLE IF NOT EXISTS public.visits (
    id BIGSERIAL PRIMARY KEY,
    opened_at BIGINT NOT NULL,
    who TEXT NOT NULL,
    ip TEXT,
    ua TEXT,
    region TEXT,
    city TEXT,
    isp TEXT
  )`)
  try { await runSql("ALTER TABLE public.visits ADD COLUMN IF NOT EXISTS region TEXT") } catch (error) {}
  try { await runSql("ALTER TABLE public.visits ADD COLUMN IF NOT EXISTS city TEXT") } catch (error) {}
  try { await runSql("ALTER TABLE public.visits ADD COLUMN IF NOT EXISTS isp TEXT") } catch (error) {}
  try { await runSql("ALTER TABLE public.visits ADD COLUMN IF NOT EXISTS device TEXT") } catch (error) {}
  try { await runSql("ALTER TABLE public.visits ADD COLUMN IF NOT EXISTS did TEXT") } catch (error) {}
  try { await runSql("ALTER TABLE public.visits ADD COLUMN IF NOT EXISTS lasted_ms BIGINT") } catch (error) {}
  try { await runSql("ALTER TABLE public.visits ADD COLUMN IF NOT EXISTS last_seen BIGINT") } catch (error) {}
  try { await runSql("ALTER TABLE public.visits ADD COLUMN IF NOT EXISTS features TEXT") } catch (error) {}
  try { await runSql("ALTER TABLE public.visits ADD COLUMN IF NOT EXISTS events TEXT") } catch (error) {}
  visitsReady = true
}

function provinceFromAsn(as, asname, org) {
  const text = [as, asname, org].join(" ")
  const rules = [
    [/shanghai|上海/i, "上海"],
    [/guangdong|广东/i, "广东"],
    [/zhejiang|浙江/i, "浙江"],
    [/jiangsu|江苏/i, "江苏"],
    [/sichuan|四川/i, "四川"],
    [/chongqing|重庆/i, "重庆"],
    [/beijing|北京/i, "北京"],
    [/tianjin|天津/i, "天津"],
    [/hubei|湖北/i, "湖北"],
    [/hunan|湖南/i, "湖南"],
    [/henan|河南/i, "河南"],
    [/hebei|河北/i, "河北"],
    [/shandong|山东/i, "山东"],
    [/shanxi|山西/i, "山西"],
    [/shaanxi|陕西/i, "陕西"],
    [/anhui|安徽/i, "安徽"],
    [/fujian|福建/i, "福建"],
    [/jiangxi|江西/i, "江西"],
    [/liaoning|辽宁/i, "辽宁"],
    [/jilin|吉林/i, "吉林"],
    [/heilongjiang|黑龙江/i, "黑龙江"],
    [/yunnan|云南/i, "云南"],
    [/guizhou|贵州/i, "贵州"],
    [/guangxi|广西/i, "广西"],
    [/hainan|海南/i, "海南"],
    [/gansu|甘肃/i, "甘肃"],
    [/qinghai|青海/i, "青海"],
    [/ningxia|宁夏/i, "宁夏"],
    [/xizang|tibet|西藏/i, "西藏"],
    [/xinjiang|新疆/i, "新疆"],
    [/neimeng|inner mongolia|内蒙古/i, "内蒙古"]
  ]
  for (const [pattern, name] of rules) {
    if (pattern.test(text)) return name
  }
  return ""
}

function carrierFromAsn(as, asname, org, isp) {
  const text = [as, asname, org, isp].join(" ")
  const province = provinceFromAsn(as, asname, org)
  let brand = ""
  if (/移动|Mobile/i.test(text)) brand = "移动"
  else if (/联通|Unicom/i.test(text)) brand = "联通"
  else if (/电信|Telecom/i.test(text)) brand = "电信"
  if (province && brand) return `${province}${brand}`
  if (brand) return `中国${brand}`
  return String(isp || org || asname || "").slice(0, 80)
}

async function lookupGeo(ip) {
  const addr = String(ip || "").trim()
  if (!addr || addr === "127.0.0.1" || addr.startsWith("192.168.") || addr.startsWith("10.")) return null
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 2500)
  try {
    const res = await fetch(`http://ip-api.com/json/${encodeURIComponent(addr)}?lang=zh-CN&fields=status,country,regionName,city,isp,org,as,asname,mobile`, { signal: ctrl.signal })
    const data = await res.json()
    if (!data || data.status !== "success") return null
    const asnPlace = provinceFromAsn(data.as, data.asname, data.org)
    let region = String(data.regionName || data.country || "").slice(0, 40)
    let city = String(data.city || "").slice(0, 40)
    // 城市库常把移动出口标成北京；省级公司 ASN 更接近真实网段
    if (asnPlace && region && asnPlace !== region.replace(/[省市]$/, "") && asnPlace !== region) {
      region = asnPlace
      city = asnPlace
    } else if (asnPlace && !region) {
      region = asnPlace
    }
    return {
      region,
      city,
      isp: carrierFromAsn(data.as, data.asname, data.org, data.isp)
    }
  } catch (error) {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function saveVisitGeo(id, ip) {
  const geo = await lookupGeo(ip)
  if (!geo || !id) return
  await runSql(`UPDATE public.visits SET region=${lit(geo.region)}, city=${lit(geo.city)}, isp=${lit(geo.isp)} WHERE id=${lit(Number(id))}`)
}

async function backfillVisitGeo() {
  const empty = await runSql(`SELECT id, ip FROM public.visits WHERE ip IS NOT NULL AND ip<>'' AND (region IS NULL OR region='') ORDER BY opened_at DESC LIMIT 8`)
  const suspect = await runSql(`SELECT id, ip FROM public.visits WHERE ip IS NOT NULL AND ip<>'' AND region ILIKE '%北京%' AND isp ILIKE '%Mobile%' ORDER BY opened_at DESC LIMIT 8`)
  const seen = new Set()
  const rows = []
  for (const row of empty.concat(suspect)) {
    if (seen.has(row.id)) continue
    seen.add(row.id)
    rows.push(row)
  }
  await Promise.all(rows.map((row) => saveVisitGeo(row.id, row.ip).catch(() => {})))
}

function readDeviceHint(body) {
  const hint = body && body.device && typeof body.device === "object" ? body.device : {}
  const screen = String(hint.screen || "").replace(/[^0-9x×]/gi, "").slice(0, 20)
  return {
    platform: String(hint.platform || "").slice(0, 40),
    mobile: !!hint.mobile,
    screen: /^\d{2,5}[x×]\d{2,5}$/i.test(screen) ? screen : ""
  }
}

function describeDevice(ua, hint) {
  const text = String(ua || "")
  const extra = hint && typeof hint === "object" ? hint : {}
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
  } else if (/CrOS/i.test(text)) {
    kind = "Chromebook"
  } else if (/Linux/i.test(text) && /Mobile|Phone/i.test(text)) {
    kind = "手机"
  } else if (/Linux/i.test(text) || /Win|Mac|platform/i.test(extra.platform || "")) {
    kind = extra.mobile ? "手机" : "电脑"
  } else if (/Phone|Mobile/i.test(text) || extra.mobile) {
    kind = "手机"
  }
  const parts = [kind]
  if (wechat) parts.push("微信")
  if (extra.screen) parts.push(String(extra.screen).replace(/x/i, "×"))
  return parts.join(" · ").slice(0, 80)
}

function mapVisit(row) {
  return {
    at: Number(row.opened_at || 0),
    who: row.who || "",
    ip: row.ip || "",
    ua: row.ua || "",
    region: row.region || "",
    city: row.city || "",
    isp: row.isp || "",
    device: row.device || describeDevice(row.ua),
    did: row.did || row.DID || "",
    lasted: Number(row.lasted_ms || 0),
    uses: row.features || "",
    events: parseEvents(row.events)
  }
}

// 一次来访里的详细操作：[{ t: 秒级时间戳, k: 类别, d: 一句话 }]，最多 120 条，只收白名单类别、文字截短
const EVENT_KINDS = { page: 1, open: 1, letter: 1, photo: 1, video: 1, show: 1, add: 1, edit: 1, del: 1, music: 1, dl: 1 }

function readEvents(list) {
  if (!Array.isArray(list)) return []
  const out = []
  list.forEach((item) => {
    if (out.length >= 120 || !item || typeof item !== "object") return
    const k = String(item.k || "")
    const d = String(item.d || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 40)
    const t = Math.trunc(Number(item.t) || 0)
    if (!EVENT_KINDS[k] || !d || !t) return
    out.push({ t, k, d })
  })
  return out
}

function parseEvents(text) {
  if (!text) return []
  try {
    return readEvents(JSON.parse(String(text)))
  } catch (error) {
    return []
  }
}

function readDid(body) {
  const raw = String(body && body.did || "").trim().toLowerCase()
  if (!/^[a-f0-9]{8,32}$/.test(raw)) return ""
  return raw.slice(0, 32)
}

function isToolUa(ua) {
  return /curl|wget|python-requests|httpie|postman|okhttp/i.test(String(ua || ""))
}

function readFeatures(list) {
  const allow = { 我们: 1, 纪念: 1, 想你: 1, 写下: 1, 放映: 1, 看照片: 1, 来访: 1, 音乐: 1 }
  if (!Array.isArray(list)) return []
  const out = []
  list.forEach((item) => {
    const name = String(item || "").trim()
    if (allow[name] && !out.includes(name)) out.push(name)
  })
  return out.slice(0, 8)
}

function mergeFeatures(oldText, names) {
  const old = String(oldText || "").split(/[,，]/).map((item) => item.trim()).filter(Boolean)
  const out = []
  old.concat(names || []).forEach((name) => {
    if (name && !out.includes(name)) out.push(name)
  })
  return out.slice(0, 8).join(",")
}

async function touchVisit(body) {
  const id = Number(body && body.visitId || 0)
  if (!id) return
  await ensureVisitsTable()
  const lasted = Math.max(0, Math.min(8 * 60 * 60 * 1000, Number(body.lasted) || 0))
  const names = readFeatures(body.uses)
  const now = Date.now()
  const rows = await runSql(`SELECT id, features, events FROM public.visits WHERE id=${lit(id)} LIMIT 1`)
  if (!rows.length) return
  const features = mergeFeatures(rows[0].features, names)
  // 网页每次把到目前为止的全部操作发上来；只在比库里的多（或一样多）时才覆盖，避免旧的包把新的冲掉
  const sent = readEvents(body.events)
  const had = parseEvents(rows[0].events)
  const eventsSql = sent.length && sent.length >= had.length ? `, events=${lit(JSON.stringify(sent))}` : ""
  await runSql(`UPDATE public.visits SET last_seen=${lit(now)}, lasted_ms=GREATEST(COALESCE(lasted_ms,0), ${lit(lasted)}), features=${lit(features)}${eventsSql} WHERE id=${lit(id)}`)
}

async function recordVisit(event, who, body) {
  try {
    await ensureVisitsTable()
    const ip = visitorIp(event)
    const ua = visitorUa(event)
    if (isToolUa(ua)) return 0
    const now = Date.now()
    const did = readDid(body)
    const recent = did
      ? await runSql(`SELECT id FROM public.visits WHERE who=${lit(who)} AND did=${lit(did)} AND opened_at>${lit(now - 15 * 1000)} LIMIT 1`)
      : await runSql(`SELECT id FROM public.visits WHERE who=${lit(who)} AND ip=${lit(ip)} AND opened_at>${lit(now - 15 * 1000)} LIMIT 1`)
    if (recent.length) return Number(recent[0].id || 0)
    const device = describeDevice(ua, readDeviceHint(body))
    const rows = await runSql(`INSERT INTO public.visits (opened_at, who, ip, ua, device, did, lasted_ms, last_seen, features) VALUES (${lit(now)}, ${lit(who)}, ${lit(ip)}, ${lit(ua)}, ${lit(device)}, ${lit(did)}, 0, ${lit(now)}, '') RETURNING id`)
    let id = rows[0] && rows[0].id
    if (!id) {
      // 这个数据库的 INSERT ... RETURNING 偶尔不返回行：按刚写入的条件再查一次编号，不然网页拿到 0，之后的时长和功能记不上
      const again = await runSql(`SELECT id FROM public.visits WHERE who=${lit(who)} AND opened_at=${lit(now)} AND ${did ? `did=${lit(did)}` : `ip=${lit(ip)}`} ORDER BY id DESC LIMIT 1`)
      id = again[0] && again[0].id
    }
    await saveVisitGeo(id, ip).catch(() => {})
    return Number(id || 0)
  } catch (error) {
    return 0
  }
}

function lit(value) {
  if (value == null || value === "") return "NULL"
  if (typeof value === "number" && Number.isFinite(value)) return String(Math.trunc(value))
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE"
  return `'${String(value).replace(/'/g, "''")}'`
}

function jsonb(value) {
  return `${lit(JSON.stringify(value || []))}::jsonb`
}

function sqlClient() {
  if (!process.env.TENCENTCLOUD_SECRETID || !process.env.TENCENTCLOUD_SECRETKEY) {
    throw new Error("云函数还没有管理密钥，请确认这是事件型云函数")
  }
  return new TcbClient({
    credential: {
      secretId: process.env.TENCENTCLOUD_SECRETID,
      secretKey: process.env.TENCENTCLOUD_SECRETKEY,
      token: process.env.TENCENTCLOUD_SESSIONTOKEN
    },
    region: process.env.TENCENTCLOUD_REGION || "ap-shanghai",
    profile: {
      httpProfile: { endpoint: "tcb.tencentcloudapi.com" }
    }
  })
}

function parseRows(result) {
  const data = result && (result.Response || result.data || result)
  const columns = data.Columns || data.columns || []
  const rows = data.Rows || data.rows || []
  return rows.map((row) => {
    const arr = typeof row === "string" ? JSON.parse(row) : row
    const item = {}
    columns.forEach((col, index) => {
      const name = typeof col === "string" ? col : (col && (col.Name || col.name || col.ColumnName) || "")
      item[name] = arr[index]
      if (name) item[String(name).toLowerCase()] = arr[index]
    })
    return item
  })
}

async function findIdByClient(clientId) {
  if (!clientId) return ""
  const rows = await runSql(`SELECT id FROM public.moments WHERE client_id=${lit(clientId)} ORDER BY id DESC LIMIT 1`)
  return rows[0] && rows[0].id ? String(rows[0].id) : ""
}

async function runSql(sql) {
  const client = sqlClient()
  const result = await client.ExecutePGSql({
    EnvId: ENV_ID,
    Sql: sql
  })
  return parseRows(result)
}

function fromRow(row) {
  let files = row.files || []
  if (typeof files === "string") {
    try {
      files = JSON.parse(files)
    } catch (error) {
      files = []
    }
  }
  return {
    id: row.client_id || String(row.id),
    objectId: String(row.id),
    type: row.type,
    title: row.title,
    body: row.body || "",
    happenedAt: Number(row.happened_at || 0),
    createdAt: Number(row.created_at_client || 0) || Number(row.happened_at || 0),
    demo: row.demo === true || row.demo === "t" || row.demo === "true",
    files
  }
}

async function refreshFiles(entries) {
  const ids = []
  for (const entry of entries) {
    for (const file of entry.files || []) {
      if (file.fileID) ids.push(file.fileID)
    }
  }
  if (!ids.length || typeof app.getTempFileURL !== "function") return entries
  const map = {}
  for (let i = 0; i < ids.length; i += 50) {
    const result = await app.getTempFileURL({ fileList: ids.slice(i, i + 50) })
    for (const row of result.fileList || []) {
      map[row.fileID] = row.tempFileURL || row.url || ""
    }
  }
  return entries.map((entry) => ({
    ...entry,
    files: (entry.files || []).map((file) => {
      if (file.fileID && map[file.fileID]) return { ...file, url: map[file.fileID] }
      if (file.fileID && !file.url) {
        const path = String(file.fileID).replace(/^cloud:\/\/[^/]+\//, "")
        return { ...file, url: publicFileUrl(path) }
      }
      return file
    })
  }))
}

function safeExt(name, mime) {
  const fromName = String(name || "").split(".").pop() || ""
  if (/^[a-z0-9]{1,8}$/i.test(fromName)) return fromName.toLowerCase()
  if (String(mime || "").includes("png")) return "png"
  if (String(mime || "").includes("jpeg") || String(mime || "").includes("jpg")) return "jpg"
  if (String(mime || "").includes("webp")) return "webp"
  if (String(mime || "").includes("gif")) return "gif"
  if (String(mime || "").includes("mp4")) return "mp4"
  if (String(mime || "").includes("mpeg") || String(mime || "").includes("mp3") || /\.mp3$/i.test(String(name || ""))) return "mp3"
  if (String(mime || "").includes("pdf")) return "pdf"
  return "bin"
}

const STORAGE_BUCKET = "7a69-ziqinghuiyilu-d0gzmlqwm75797fd9-1485207164"
const STORAGE_REGION = "ap-shanghai"

function signCosPut(cloudPath) {
  const secretId = process.env.TENCENTCLOUD_SECRETID
  const secretKey = process.env.TENCENTCLOUD_SECRETKEY
  const token = process.env.TENCENTCLOUD_SESSIONTOKEN
  if (!secretId || !secretKey) throw new Error("云函数没有上传密钥")
  const key = String(cloudPath).replace(/^\/+/, "")
  const host = `${STORAGE_BUCKET}.cos.${STORAGE_REGION}.myqcloud.com`
  const now = Math.floor(Date.now() / 1000)
  const signTime = `${now};${now + 1800}`
  const signKey = crypto.createHmac("sha1", secretKey).update(signTime).digest("hex")
  const paramList = token ? "x-cos-security-token" : ""
  const urlParam = token ? `x-cos-security-token=${token}` : ""
  const httpString = `put\n/${key}\n${urlParam}\nhost=${host}\n`
  const stringToSign = `sha1\n${signTime}\n${crypto.createHash("sha1").update(httpString).digest("hex")}\n`
  const signature = crypto.createHmac("sha1", signKey).update(stringToSign).digest("hex")
  const authorization = [
    "q-sign-algorithm=sha1",
    `q-ak=${secretId}`,
    `q-sign-time=${signTime}`,
    `q-key-time=${signTime}`,
    "q-header-list=host",
    `q-url-param-list=${paramList}`,
    `q-signature=${signature}`
  ].join("&")
  const query = token
    ? `${authorization}&x-cos-security-token=${encodeURIComponent(token)}`
    : authorization
  return {
    uploadUrl: `https://${host}/${key}?${query}`,
    fileID: `cloud://${ENV_ID}.${STORAGE_BUCKET}/${key}`,
    mode: "put"
  }
}

function publicFileUrl(cloudPath) {
  return `https://${STORAGE_BUCKET}.tcb.qcloud.la/${String(cloudPath).replace(/^\/+/, "")}`
}

function cosClient() {
  return new COS({
    SecretId: process.env.TENCENTCLOUD_SECRETID,
    SecretKey: process.env.TENCENTCLOUD_SECRETKEY,
    SecurityToken: process.env.TENCENTCLOUD_SESSIONTOKEN,
    Protocol: "https:"
  })
}

let corsReady = false

async function ensureCosCors() {
  if (corsReady) return
  const cos = cosClient()
  await new Promise((resolve, reject) => {
    cos.putBucketCors({
      Bucket: STORAGE_BUCKET,
      Region: STORAGE_REGION,
      CORSRules: [{
        AllowedOrigin: ["*", "https://bailiangang-617.github.io"],
        AllowedMethod: ["GET", "PUT", "POST", "HEAD", "DELETE"],
        AllowedHeader: ["*"],
        ExposeHeader: ["ETag", "x-cos-request-id"],
        MaxAgeSeconds: 600
      }]
    }, (err, data) => {
      if (err) {
        reject(new Error(`无法开放云存储跨域 ${err.statusCode || ""}: ${err.message || err.Code || "unknown"}`))
        return
      }
      resolve(data)
    })
  })
  corsReady = true
}

async function prepareUpload(file = {}) {
  let corsError = ""
  try {
    await ensureCosCors()
  } catch (error) {
    corsError = error.message || "cors failed"
  }
  const ext = safeExt(file.name, file.mime)
  const cloudPath = `moments/${Date.now()}-${Math.random().toString(16).slice(2, 10)}.${ext}`.replace(/[^\w./-]/g, "")
  if (typeof app.getUploadMetadata === "function") {
    try {
      const raw = await app.getUploadMetadata({ cloudPath })
      const meta = raw && (raw.data || raw)
      const uploadUrl = meta && (meta.url || meta.downloadUrl || meta.requestUrl || meta.uploadUrl)
      if (uploadUrl) {
        return {
          cloudPath,
          fileID: meta.fileId || meta.fileID || `cloud://${ENV_ID}.${STORAGE_BUCKET}/${cloudPath}`,
          uploadUrl,
          authorization: meta.authorization || meta.auth || "",
          token: meta.token || "",
          cosFileId: meta.cosFileId || meta.cosFileID || "",
          mode: meta.authorization ? "form" : "put",
          url: publicFileUrl(cloudPath),
          corsError
        }
      }
    } catch (error) {
      // fall through to COS sign
    }
  }
  return { cloudPath, corsError, url: publicFileUrl(cloudPath), ...signCosPut(cloudPath) }
}

async function uploadChunk(body) {
  const uploadId = String(body.uploadId || "").replace(/[^\w-]/g, "")
  const index = Number(body.index)
  if (!uploadId || !body.data || !Number.isFinite(index)) throw new Error("分片无效")
  const uploaded = await app.uploadFile({
    cloudPath: `tmp/${uploadId}/${index}`.replace(/[^\w./-]/g, ""),
    fileContent: Buffer.from(body.data, "base64")
  })
  return { fileID: uploaded.fileID }
}

async function finishUpload(body) {
  const ids = Array.isArray(body.fileIDs) ? body.fileIDs.filter(Boolean) : []
  if (!ids.length) throw new Error("没有收到文件分片")
  const parts = []
  for (const fileID of ids) {
    const downloaded = await app.downloadFile({ fileID })
    parts.push(downloaded.fileContent)
  }
  const ext = safeExt(body.name, body.mime)
  const uploaded = await app.uploadFile({
    cloudPath: `moments/${Date.now()}-${Math.random().toString(16).slice(2, 10)}.${ext}`.replace(/[^\w./-]/g, ""),
    fileContent: Buffer.concat(parts)
  })
  if (typeof app.deleteFile === "function") {
    try {
      await app.deleteFile({ fileList: ids })
    } catch (error) {
      // ignore temp cleanup
    }
  }
  const preview = (await refreshFiles([{ files: [{ fileID: uploaded.fileID }] }]))[0]
  return {
    fileID: uploaded.fileID,
    url: preview && preview.files && preview.files[0] && preview.files[0].url || ""
  }
}

async function uploadOne(file) {
  if (file.fileID || file.url) {
    return {
      id: file.id,
      name: file.name,
      mime: file.mime,
      url: file.fileID ? "" : file.url || "",
      fileID: file.fileID || ""
    }
  }
  return null
}

exports.main = async (event = {}) => {
  const method = event.httpMethod || event.requestContext && event.requestContext.httpMethod || "POST"
  if (String(method).toUpperCase() === "OPTIONS") {
    return { statusCode: 204, headers: cors, body: "" }
  }

  const body = parseBody(event)
  const key = body.key || header(event, "x-moments-key")
  const canRead = key === EDIT_KEY || key === VIEW_KEY
  const canWrite = key === EDIT_KEY
  if (!canRead) return fail("口令不对", 401)

  try {
    if (body.action === "prepareUpload") {
      if (!canWrite) return fail("这本册子只能看", 403)
      return ok({ upload: await prepareUpload(body.file || {}) })
    }

    if (body.action === "uploadChunk") {
      if (!canWrite) return fail("这本册子只能看", 403)
      return ok(await uploadChunk(body))
    }

    if (body.action === "finishUpload") {
      if (!canWrite) return fail("这本册子只能看", 403)
      return ok(await finishUpload(body))
    }

    if (body.action === "list") {
      const rows = await runSql("SELECT id, client_id, type, title, body, happened_at, created_at_client, demo, files FROM public.moments ORDER BY happened_at DESC LIMIT 200")
      return ok({ entries: await refreshFiles(rows.map(fromRow)) })
    }

    if (body.action === "visit") {
      if (body.visitId) {
        await touchVisit(body)
        return ok({})
      }
      const visitId = await recordVisit(event, canWrite ? "edit" : "view", body)
      return ok({ visitId })
    }

    if (body.action === "visits") {
      if (!canWrite) return fail("这本册子只能看", 403)
      await ensureVisitsTable()
      await backfillVisitGeo()
      const q = String(body.q || "").trim().replace(/[%_]/g, "")
      const whoFilter = body.who === "edit" || body.who === "view" ? body.who : ""
      let sql = "SELECT opened_at, who, ip, ua, region, city, isp, device, did, lasted_ms, features, events FROM public.visits WHERE (ua IS NULL OR (ua NOT ILIKE '%curl%' AND ua NOT ILIKE '%python-requests%' AND ua NOT ILIKE '%wget%'))"
      if (whoFilter) sql += ` AND who=${lit(whoFilter)}`
      if (q) {
        const like = lit(`%${q}%`)
        sql += ` AND (ip ILIKE ${like} OR region ILIKE ${like} OR city ILIKE ${like} OR isp ILIKE ${like} OR ua ILIKE ${like} OR device ILIKE ${like} OR features ILIKE ${like})`
      }
      sql += " ORDER BY opened_at DESC LIMIT 200"
      const rows = await runSql(sql)
      return ok({ visits: rows.map(mapVisit) })
    }

    if (body.action === "save") {
      if (!canWrite) return fail("这本册子只能看", 403)
      const entry = body.entry || {}
      const files = []
      for (const file of entry.files || []) {
        const next = await uploadOne(file)
        if (next) files.push(next)
      }
      const values = {
        client_id: entry.id,
        type: entry.type,
        title: entry.title,
        body: entry.body || "",
        happened_at: entry.happenedAt || Date.now(),
        created_at_client: entry.createdAt || Date.now(),
        demo: !!entry.demo,
        files
      }
      let objectId = entry.objectId
      if (objectId) {
        await runSql(`UPDATE public.moments SET
          client_id=${lit(values.client_id)},
          type=${lit(values.type)},
          title=${lit(values.title)},
          body=${lit(values.body)},
          happened_at=${lit(values.happened_at)},
          created_at_client=${lit(values.created_at_client)},
          demo=${lit(values.demo)},
          files=${jsonb(values.files)}
          WHERE id=${lit(Number(objectId))}`)
      } else {
        const rows = await runSql(`INSERT INTO public.moments
          (client_id, type, title, body, happened_at, created_at_client, demo, files)
          VALUES (
            ${lit(values.client_id)},
            ${lit(values.type)},
            ${lit(values.title)},
            ${lit(values.body)},
            ${lit(values.happened_at)},
            ${lit(values.created_at_client)},
            ${lit(values.demo)},
            ${jsonb(values.files)}
          ) RETURNING id`)
        objectId = rows[0] && rows[0].id
      }
      if (!objectId) objectId = await findIdByClient(values.client_id)
      const saved = (await refreshFiles([fromRow({ id: objectId, ...values, files })]))[0]
      return ok({ entry: saved })
    }

    if (body.action === "remove") {
      if (!canWrite) return fail("这本册子只能看", 403)
      if (body.objectId) {
        await runSql(`DELETE FROM public.moments WHERE id=${lit(Number(body.objectId))}`)
      }
      return ok({})
    }

    return fail("未知操作")
  } catch (error) {
    return fail(error.message || "云函数执行失败", 500)
  }
}

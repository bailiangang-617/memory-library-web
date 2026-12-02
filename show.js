// 放映：把整个网站放映成一部约 4 分钟的短片。
//
// 设计要点
// 1) 每一帧画面都是"时间 t"的纯函数（render(t)），没有定时器和随机数。
//    所以网页里实时播放，和导出成视频逐帧截图，看到的是完全同一部片子。
// 2) 时间线（build）只读一份"快照"数据，不碰页面其它逻辑，Node 里也能跑，方便检查文案。
// 3) 文案集中在下面的 COPY 里，想改字只改这一处。
;(function (root) {
  "use strict"

  // ───────────────────────── 可调参数 ─────────────────────────
  const CFG = {
    photoScenes: 8, // 第二章里最多放几幕照片
    letterChars: 38, // "想你"每条最多摘多少字
    skipDates: ["分手", "王荣钢"], // 纪念日里标题含这些字的，不放进放映
    skipLetterIds: [], // 不想放进放映的"想你"条目 id
    coverEntryId: "", // 尾声汇成的那张大图，想指定某一组照片就填它的 id；留空则自动挑合照
    petals: 34
  }

  // ───────────────────────── 文案 ─────────────────────────
  const COPY = {
    prologue: [
      { text: "紫钦，", size: "lg", at: 1.0 },
      { text: "这里没有什么大道理。", at: 3.4 },
      { text: "我只是把我们走过的路，", at: 6.2 },
      { text: "一张一张，一页一页，", at: 9.0 },
      { text: "认认真真地收了起来。", at: 11.8 }
    ],
    title: { main: "给　紫钦", sub: "一本只写给你的册子" },
    chapters: {
      first: { num: "第一章", title: "你递来的第一张照片", sub: "故事好像，就是从这里开始的。" },
      road: { num: "第二章", title: "我们走过的路", sub: "后来的每一天，都有你在画面里。" },
      days: { num: "第三章", title: "我记得的日子", sub: "有些日子，我记得比自己的还清楚。" },
      words: { num: "第四章", title: "没说出口的话", sub: "那些想你的夜里，我都写在了这里。" },
      end: { num: "尾声", title: "每一张，我都认真看过", sub: "" }
    },
    season: [
      "天冷了，我把这些翻出来取暖。", // 冬
      "春天的风里，都是你的名字。", // 春
      "那个夏天，我第一次这样认真地喜欢一个人。", // 夏
      "后来入秋了，想你的次数比落叶还多。" // 秋
    ],
    firstPhotoLine: "原来最小的一件事，也值得记一辈子。",
    dateLine: [
      [/见面|初见|认识/, "那一天起，日子开始有了颜色。"],
      [/表白|在一起|恋爱|官宣/, "那一天，我把整颗心都交给了你。"],
      [/生日/, "愿你那天一切都好，蛋糕是紫色的。"],
      [/./, "我记得。"]
    ],
    letterFallback: ["这一天，我还是很想你。", "这一夜，也是想你的一夜。", "有些话说不出口，就写在这里。", "今天的我，也在想你。", "想你这件事，我一直没学会放下。"],
    mosaicLine: "每一张，我都认真看过。",
    closing: [
      { text: "我知道，有些路走着走着，就散了。", at: 1.0 },
      { text: "可这些日子是真的，", at: 4.6 },
      { text: "你笑起来的样子，也是真的。", at: 6.6 },
      { text: "我不求你回答什么，", at: 9.8 },
      { text: "只想让你知道——", at: 11.8 },
      { text: "遇见你，是我这一年里，最好的事。", size: "lgm", at: 13.8 }
    ],
    ending: { main: "愿你被这个世界温柔以待。", sign: "荣钢" }
  }

  // ───────────────────────── 小工具 ─────────────────────────
  const clamp = (x, a, b) => Math.min(b === undefined ? 1 : b, Math.max(a === undefined ? 0 : a, x))
  const lerp = (a, b, k) => a + (b - a) * k
  const easeOut = (k) => 1 - Math.pow(1 - k, 3)
  const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2)
  const CN_NUM = ["〇", "一", "二", "三", "四", "五", "六", "七", "八", "九"]
  const SEASONS = ["冬", "春", "夏", "秋"]

  function rng(seed) {
    let a = seed >>> 0
    return function () {
      a = (a + 0x6d2b79f5) >>> 0
      let t = a
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  function cnYear(y) {
    return String(y).split("").map((d) => CN_NUM[Number(d)] || d).join("")
  }

  function seasonOf(ts) {
    const m = new Date(ts).getMonth()
    if (m === 11 || m < 2) return 0
    if (m < 5) return 1
    if (m < 8) return 2
    return 3
  }

  function seasonKey(ts) {
    return `${new Date(ts).getFullYear()}-${seasonOf(ts)}`
  }

  function seasonLabel(ts) {
    return `${cnYear(new Date(ts).getFullYear())}  ·  ${SEASONS[seasonOf(ts)]}`
  }

  function cleanText(raw) {
    return String(raw || "").replace(/<!--[\s\S]*?-->/g, "").replace(/\r/g, "").trim()
  }

  function sentences(text) {
    return text.match(/[^。！？!?\n]+[。！？!?]*/g) || []
  }

  function trimEnd(s) {
    return s.replace(/[\s，,、；;：:。.！!？?…—-]+$/g, "")
  }

  // 超长就在逗号处收住，加省略号
  function clip(text, max) {
    const s = String(text || "").replace(/\s+/g, " ").trim()
    if (s.length <= max) return trimEnd(s) + (/[。！？!?]$/.test(s) ? s.slice(-1) : "")
    const head = s.slice(0, max)
    let cut = -1
    for (let i = head.length - 1; i >= Math.floor(max * 0.5); i--) {
      if ("，,、；;：:".includes(head[i])) {
        cut = i
        break
      }
    }
    return trimEnd(cut > 0 ? head.slice(0, cut) : head) + "…"
  }

  const LOVE_KEYS = ["想你", "爱", "喜欢", "舍不得", "忘不了", "幸福", "珍惜", "怀念", "谢谢", "在乎", "永远", "温柔", "最爱", "好想"]
  const SOFT_KEYS = ["笑", "开心", "陪", "抱", "梦", "最", "好看", "可爱"]
  // 叙事、转述的口吻（讲别人、讲经过），不像对她说的话
  const TELL_KEYS = ["打趣", "笑话", "她跟", "我跟她", "我回答", "问我", "说她", "他们", "我妈", "朋友"]
  // 工作琐事、带怨气的话，不适合放进写给她的片子里
  const WORK_KEYS = ["领导", "同事", "工位", "公司", "加班", "工作", "绩效", "老板", "出差", "项目", "客户"]
  const SOUR_KEYS = [
    "狠心", "决绝", "贱", "封杀", "拉黑", "凭什么", "恨", "骗", "耗不起", "打扰", "无感", "新人", "介绍",
    "嫌弃", "恶心", "卑微", "绝情", "当死了", "死缠烂打", "痛苦", "小丑", "钓鱼", "暴露", "偷窥", "抖音", "吃醋", "自私",
    "忘干净", "你真的", "虚荣", "交易", "报答", "回答说", "碰见"
  ]

  function lineScore(s) {
    let score = 0
    LOVE_KEYS.forEach((k) => {
      if (s.includes(k)) score += 3
    })
    SOFT_KEYS.forEach((k) => {
      if (s.includes(k)) score += 1
    })
    TELL_KEYS.forEach((k) => {
      if (s.includes(k)) score -= 4
    })
    if (s.includes("你")) score += 2
    if (s.includes("她") && !s.includes("你")) score -= 3
    WORK_KEYS.forEach((k) => {
      if (s.includes(k)) score -= 6
    })
    SOUR_KEYS.forEach((k) => {
      if (s.includes(k)) score -= 5
    })
    if (/[？?]/.test(s)) score -= 2
    score -= Math.abs(Math.min(s.length, 90) - 26) / 14
    if (/[a-zA-Z]{3,}|https?:|@|\d{4,}/.test(s)) score -= 4
    return score
  }

  const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu

  // 从一段话里挑出最像"心里话"的一小段：
  // 原文常常是一整段逗号连着的长句，所以按分句滑动取 1~3 个分句，挑得分最高的窗口。
  // 带这些词的片段一律不放：太沉重、讲工作、或带英文缩写（别人看不懂）
  const BLOCK = /跳河|一了百了|自杀|解脱|崩溃|领导|同事|工位|导师|项目|公司|加班|绩效|老板|团队|党建|工作|出差|客户|诉求|克服|干好|活干|[a-zA-Z]{2,}|[“”"「」]/

  // meta 可选：返回 { score, blocked }，预览工具用它标出需要人工看一眼的条目
  function pickLine(body, max, meta) {
    const text = cleanText(body).replace(EMOJI, "")
    const sents = sentences(text).map((s) => s.trim()).filter(Boolean)
    let best = ""
    let bestScore = -1e9
    for (const minLen of [8, 4]) {
      sents.forEach((sent, si) => {
        const cl = sent.match(/[^，,、；;：:]+[，,、；;：:]?/g) || [sent]
        for (let i = 0; i < cl.length; i++) {
          let acc = ""
          for (let j = i; j < Math.min(cl.length, i + 3); j++) {
            acc += cl[j]
            const line = trimEnd(acc)
            const n = Array.from(line).length
            if (n > max) break
            if (n < minLen || BLOCK.test(line)) continue
            let score = lineScore(line)
            if (j === cl.length - 1) score += 0.6 // 说完一整句
            if (i === 0 && si === 0) score += 0.3
            if (score > bestScore) {
              bestScore = score
              best = line + (j === cl.length - 1 && /[。！？!?]$/.test(sent) ? sent.slice(-1) : "")
            }
          }
        }
      })
      if (best) break
    }
    if (meta) {
      meta.score = bestScore
      meta.blocked = !best
    }
    return best || clip(text, max)
  }

  const CN_UNIT = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"]
  function cnNum(n) {
    if (n <= 10) return CN_UNIT[n]
    if (n < 20) return `十${CN_UNIT[n - 10]}`
    const t = Math.floor(n / 10)
    return `${CN_UNIT[t]}十${CN_UNIT[n % 10]}`
  }
  function cnMonthDay(d) {
    return `${cnNum(d.getMonth() + 1)}月${cnNum(d.getDate())}日`
  }

  // 照片下面的一句话：先取第一句，不要太长
  function pickQuote(body, max) {
    const text = cleanText(body)
    if (!text) return ""
    const first = (sentences(text).map((s) => s.trim()).filter(Boolean)[0]) || text
    return clip(first, max)
  }

  function looksLikeDayLabel(s) {
    return /^[正一二三四五六七八九十冬]+月\s*\d{1,2}日$/.test(String(s || "").trim())
  }

  function parseDate(value) {
    const m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(String(value || "").trim())
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null
  }

  function dayStart(ts) {
    const d = new Date(ts)
    d.setHours(0, 0, 0, 0)
    return d
  }

  function pad2(n) {
    return n < 10 ? `0${n}` : `${n}`
  }

  // ───────────────────────── 时间线 ─────────────────────────
  function cardDur(lines, cps, tail) {
    let end = 0
    lines.forEach((l) => {
      const c = l.cps || cps
      end = Math.max(end, l.at + (l.flourish ? 1.2 : Array.from(l.text || "").length / c + 0.5))
    })
    return end + tail
  }

  function build(snap, opt) {
    const cfg = Object.assign({}, CFG, opt || {})
    const now = snap.now || Date.now()
    const entries = (snap.entries || [])
      .filter((e) => e.images && e.images.length)
      .slice()
      .sort((a, b) => a.at - b.at)
    const seenBody = new Set()
    const letters = (snap.toyous || [])
      .filter((t) => cleanText(t.body) && !cfg.skipLetterIds.includes(t.id))
      .slice()
      .sort((a, b) => a.at - b.at)
      .filter((t) => {
        const key = cleanText(t.body)
        if (seenBody.has(key)) return false
        seenBody.add(key)
        return true
      })
    const dates = (snap.dates || []).filter((d) => parseDate(d.date) && !cfg.skipDates.some((w) => String(d.title || "").includes(w)))

    const scenes = []
    const chapters = []
    const petalKeys = []
    let cur = 0
    let fbIndex = 0

    function add(scene, ov) {
      scene.start = Math.max(0, cur - (ov || 0))
      scene.fi = scene.fi === undefined ? 0.9 : scene.fi
      scene.fo = scene.fo === undefined ? 0.9 : scene.fo
      cur = scene.start + scene.dur
      scenes.push(scene)
      return scene
    }
    function chapter(name, level) {
      chapters.push({ name, start: cur })
      petalKeys.push([cur, level])
    }
    function card(lines, tail, extra) {
      const cps = (extra && extra.cps) || 7
      return Object.assign({ kind: "card", lines, cps, dur: cardDur(lines, cps, tail === undefined ? 2.4 : tail) }, extra || {})
    }
    function head(c) {
      const lines = [
        { text: c.num, size: "sm", gold: true, at: 0.4 },
        { text: c.title, size: "lg", at: 1.1 }
      ]
      if (c.sub) lines.push({ text: c.sub, size: "sm", at: 2.7 })
      return card(lines, 1.2)
    }

    // 序幕
    chapter("序", 0.3)
    add(card(COPY.prologue.map((l) => Object.assign({}, l)), 2.2, { fi: 1.6 }))
    add(card([
      { text: COPY.title.main, size: "xl", at: 0.8, cps: 4 },
      { flourish: true, at: 3.2 },
      { text: COPY.title.sub, size: "sm", gold: true, at: 3.8 }
    ], 1.6))

    // 第一章
    let first = entries.find((e) => /第一张/.test(e.title || "")) || entries[0]
    if (first) {
      chapter(COPY.chapters.first.title, 0.35)
      add(head(COPY.chapters.first))
      const quote = pickQuote(first.body, 36) || COPY.firstPhotoLine
      add({
        kind: "photo", img: first.images[0], title: titleOf(first), quote, develop: true, dir: 1, dur: 11, fi: 1.4, fo: 1.2
      })
    }

    // 第二章
    const rest = entries.filter((e) => e !== first)
    if (rest.length) {
      chapter(COPY.chapters.road.title, 0.55)
      add(head(COPY.chapters.road))
      const picked = pickSpread(rest, cfg.photoScenes)
      let lastSeason = ""
      picked.forEach((e, i) => {
        const sk = seasonKey(e.at)
        if (sk !== lastSeason) {
          lastSeason = sk
          add(card([
            { text: seasonLabel(e.at), size: "sm", gold: true, at: 0.4 },
            { flourish: true, at: 1.0 },
            { text: COPY.season[seasonOf(e.at)], size: "md", at: 1.5 }
          ], 1.2, { fi: 0.8, fo: 0.8 }))
        }
        const quote = pickQuote(e.body, 34)
        const many = e.images.length >= 2 && i % 2 === 0
        if (many) {
          const imgs = e.images.slice(0, e.images.length >= 3 ? 3 : 2)
          add({ kind: "pol", imgs, title: titleOf(e), quote, dur: 7.2, fi: 0.9, fo: 0.9 }, 0.5)
        } else {
          add({ kind: "photo", img: e.images[0], title: titleOf(e), quote, dir: i % 2 ? -1 : 1, dur: 5.8, fi: 0.9, fo: 0.9 }, 0.5)
        }
      })
    }

    // 第三章
    if (dates.length) {
      chapter(COPY.chapters.days.title, 0.4)
      add(head(COPY.chapters.days))
      dates.slice().sort((a, b) => parseDate(a.date) - parseDate(b.date)).forEach((d) => {
        add(dateScene(d, now))
      })
    }

    // 第四章
    if (letters.length) {
      chapter(COPY.chapters.words.title, 0.18)
      add(head(COPY.chapters.words))
      letters.forEach((t) => {
        const meta = {}
        let line = pickLine(t.body, cfg.letterChars, meta)
        // 实在挑不出合适的原话时，用一句忠于它的概括代替，这一条依然留在片子里
        const fallback = meta.blocked || meta.score < 2.5
        if (fallback) line = COPY.letterFallback[fbIndex++ % COPY.letterFallback.length]
        const n = Array.from(line).length
        const stamp = stampOf(t.at)
        add({
          kind: "words", text: line, stamp, img: (t.images && t.images[0]) || null,
          letterId: t.id, warn: fallback,
          dur: clamp(1.0 + n / 12 + 2.3, 5, 8.2), fi: 0.9, fo: 0.9
        }, 0.3)
      })
    }

    // 尾声
    chapter(COPY.chapters.end.title, 0.9)
    const allImgs = []
    entries.forEach((e) => e.images.forEach((im) => allImgs.push(im)))
    ;(snap.toyous || []).forEach((t) => (t.images || []).forEach((im) => allImgs.push(im)))
    if (allImgs.length) {
      const coverImg = pickCover(entries, cfg.coverEntryId) || snap.cover || (entries[entries.length - 1] && entries[entries.length - 1].images[0]) || allImgs[0]
      add({ kind: "mosaic", tiles: mosaicTiles(allImgs), cover: coverImg, line: COPY.mosaicLine, dur: 12.6, fi: 1.2, fo: 1.2 })
    }
    const stats = []
    if (entries.length) stats.push({ to: entries.length, label: "个日子" })
    const imgCount = allImgs.length
    if (imgCount) stats.push({ to: imgCount, label: "张照片" })
    if (letters.length) stats.push({ to: letters.length, label: "段想你的话" })
    const met = dates.find((d) => /见面|初见|认识/.test(d.title || ""))
    if (met) stats.push({ to: Math.max(0, Math.floor((dayStart(now) - parseDate(met.date)) / 86400000)), label: "天，从第一次见你" })
    if (stats.length) add({ kind: "stats", rows: stats, dur: 3.4 + stats.length * 1.1, fi: 1.0, fo: 1.0 })
    add(card(COPY.closing.map((l) => Object.assign({}, l)), 2.4, { cps: 7, fi: 1.4, fo: 1.2 }))
    const d = new Date(now)
    const endLines = [
      { text: COPY.ending.main, size: "lg", at: 1.0, cps: 5.5 },
      { flourish: true, at: 4.2 },
      { text: COPY.ending.sign, size: "md", gold: true, at: 4.8 },
      { text: `${cnYear(d.getFullYear())}年${cnMonthDay(d)}`, size: "sm", at: 5.8 }
    ]
    add(card(endLines, 3.2, { fi: 1.4, fo: 0, last: true }))

    const duration = Math.max.apply(null, scenes.map((s) => s.start + s.dur))
    petalKeys.push([duration, 0.9])
    scenes.forEach((s, i) => {
      s.id = i
      s.fi = Math.min(s.fi, s.dur / 2)
      s.fo = Math.min(s.fo, s.dur / 2)
    })
    return { scenes, chapters, duration, petalKeys, counts: { days: entries.length, photos: imgCount, letters: letters.length } }

    function titleOf(e) {
      const t = String(e.title || "").trim()
      return t && !looksLikeDayLabel(t) ? t : ""
    }
  }

  function stampOf(at) {
    return cnMonthDay(new Date(at))
  }

  // 尾声里汇成的那张大图：优先"我们俩"的合照；也可以用 CFG.coverEntryId 手动指定某一组
  function pickCover(entries, forcedId) {
    if (forcedId) {
      const hit = entries.find((e) => e.id === forcedId)
      if (hit) return hit.images[0]
    }
    let best = null
    let bestScore = 0
    entries.forEach((e) => {
      const title = String(e.title || "")
      const text = `${title} ${cleanText(e.body)}`
      let s = 0
      if (/合照|合影/.test(title)) s += 5
      if (/我们|我俩|咱俩/.test(title)) s += 3
      if (/合照|合影|一起|我们俩|我俩/.test(text)) s += 2
      if (e.images.length >= 2) s += 0.5
      if (s > bestScore) {
        bestScore = s
        best = e
      }
    })
    return best ? best.images[0] : null
  }

  // 在时间上均匀地挑 n 个，每一段里取"最有话说"的那个
  function pickSpread(list, n) {
    if (list.length <= n) return list.slice()
    const score = (e) => {
      const body = cleanText(e.body)
      let love = 0
      LOVE_KEYS.forEach((k) => {
        if (body.includes(k)) love += 1
      })
      return titleScore(e) + Math.min(body.length, 120) / 40 + (e.images.length >= 2 ? 1 : 0) + Math.min(love, 3) - (/测试/.test(e.title || "") ? 9 : 0)
    }
    const out = []
    for (let k = 0; k < n; k++) {
      const a = Math.floor((k * list.length) / n)
      const b = Math.floor(((k + 1) * list.length) / n)
      let best = list[a]
      let bs = -1
      for (let i = a; i < b; i++) {
        const s = score(list[i])
        if (s > bs) {
          bs = s
          best = list[i]
        }
      }
      out.push(best)
    }
    return out
  }

  function titleScore(e) {
    const t = String(e.title || "").trim()
    return t && !looksLikeDayLabel(t) ? 2 : 0
  }

  function mosaicTiles(imgs) {
    const r = rng(20261202)
    const order = imgs.map((_, i) => i)
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1))
      const t = order[i]
      order[i] = order[j]
      order[j] = t
    }
    const count = 7 * 16
    const tiles = []
    for (let i = 0; i < count; i++) tiles.push({ img: imgs[order[i % order.length]], delay: r() * 4.4 })
    return tiles
  }

  function dateScene(d, now) {
    const start = parseDate(d.date)
    const today = dayStart(now)
    const birthday = /生日/.test(d.title || "")
    let kicker
    let headWord
    let to
    let label = "天"
    if (birthday) {
      kicker = `${pad2(start.getMonth() + 1)} · ${pad2(start.getDate())}`
      let next = new Date(today.getFullYear(), start.getMonth(), start.getDate())
      if (next < today) next = new Date(today.getFullYear() + 1, start.getMonth(), start.getDate())
      to = Math.round((next - today) / 86400000)
      headWord = "下一次，还有"
    } else {
      kicker = `${start.getFullYear()} · ${pad2(start.getMonth() + 1)} · ${pad2(start.getDate())}`
      to = Math.max(0, Math.floor((today - start) / 86400000))
      headWord = "到今天，已经"
    }
    const sub = COPY.dateLine.find((row) => row[0].test(d.title || ""))[1]
    return { kind: "date", kicker, title: d.title || "", headWord, to, label, sub, dur: 6.4, fi: 0.8, fo: 0.8 }
  }

  function imagesOf(scene) {
    const out = []
    if (scene.img) out.push(scene.img)
    if (scene.imgs) scene.imgs.forEach((i) => out.push(i))
    if (scene.kind === "mosaic" && scene.cover) out.push(scene.cover)
    return out
  }

  // ───────────────────────── 画面 ─────────────────────────
  function div(cls) {
    const el = document.createElement("div")
    if (cls) el.className = cls
    return el
  }

  function esc(s) {
    return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  }

  // required=true 的图没加载好，片子就先等一等
  function mkImg(cls, rec, prefer, required) {
    const el = new Image()
    el.className = cls
    el.alt = ""
    el.decoding = "async"
    el._ok = false
    el._req = !!required
    const done = () => {
      el._ok = true
    }
    el.onload = () => {
      if (el.decode) el.decode().catch(() => {}).then(done)
      else done()
    }
    el.onerror = () => {
      if (!el._retry && rec.thumb && rec.thumb !== rec.src && el.getAttribute("src") !== rec.thumb) {
        el._retry = true
        el.src = rec.thumb
        return
      }
      el._bad = true
      el.style.visibility = "hidden"
      done()
    }
    const first = prefer === "thumb" ? rec.thumb || rec.src : rec.src
    el.src = first
    return el
  }

  function mkCard(sc) {
    const el = div("show-scene show-card")
    const rows = sc.lines.map((l) => {
      if (l.flourish) {
        const f = document.createElement("i")
        f.className = "show-flourish"
        el.appendChild(f)
        return { l, f }
      }
      const row = div(`show-line ${l.size || "md"}${l.gold ? " gold" : ""}`)
      const chars = Array.from(l.text).map((ch) => {
        const s = document.createElement("span")
        s.className = "c"
        s.textContent = ch
        row.appendChild(s)
        return s
      })
      el.appendChild(row)
      return { l, chars }
    })
    return {
      el,
      imgs: [],
      update(lt) {
        rows.forEach((r) => {
          if (r.f) {
            const k = easeOut(clamp((lt - r.l.at) / 1.2))
            r.f.style.opacity = k
            r.f.style.transform = `scaleX(${k})`
            return
          }
          const cps = r.l.cps || sc.cps || 7
          r.chars.forEach((c, j) => {
            const o = clamp((lt - r.l.at - j / cps) / 0.5)
            if (c._o !== o) {
              c._o = o
              c.style.opacity = o
            }
          })
        })
      }
    }
  }

  function capHtml(sc) {
    return `${sc.title ? `<h3>${esc(sc.title)}</h3>` : ""}${sc.quote ? `<p>${esc(sc.quote)}</p>` : ""}`
  }

  function mkPhoto(sc) {
    const el = div("show-scene show-photo")
    const bg = mkImg("bg", sc.img, "thumb", false)
    const shade = div("shade")
    const box = div("box")
    const main = mkImg("main", sc.img, "full", true)
    box.appendChild(main)
    const cap = div("cap")
    cap.innerHTML = capHtml(sc)
    el.append(bg, shade, box, cap)
    return {
      el,
      imgs: [main],
      update(lt) {
        const k = clamp(lt / sc.dur)
        const dx = sc.dir * (1.4 - 2.8 * k)
        box.style.transform = `translate3d(${dx}%,${-1.6 * k}%,0) scale(${1 + 0.085 * k})`
        bg.style.transform = `scale(${1.04 + 0.05 * k})`
        if (sc.develop) {
          const d = easeOut(clamp(lt / 3.2))
          main.style.filter = `blur(${((1 - d) * 14).toFixed(2)}px) brightness(${(0.22 + 0.78 * d).toFixed(3)}) saturate(${(0.15 + 0.85 * d).toFixed(3)}) sepia(${((1 - d) * 0.7).toFixed(3)})`
        }
        const o = easeOut(clamp((lt - 1.1) / 1.1))
        cap.style.opacity = o
        cap.style.transform = `translateY(${((1 - o) * 26).toFixed(2)}%)`
      }
    }
  }

  const POL = {
    2: [{ x: 7, y: 7, w: 54, r: -4 }, { x: 38, y: 32, w: 54, r: 3.5 }],
    3: [{ x: 5, y: 5, w: 46, r: -5 }, { x: 47, y: 20, w: 46, r: 4 }, { x: 12, y: 37, w: 46, r: -2 }]
  }

  function mkPol(sc) {
    const el = div("show-scene show-photo show-pols")
    const bg = mkImg("bg", sc.imgs[0], "thumb", false)
    const shade = div("shade")
    el.append(bg, shade)
    const set = POL[sc.imgs.length] || POL[2]
    const imgs = []
    const pols = sc.imgs.map((rec, i) => {
      const p = div("pol")
      const im = mkImg("", rec, "full", true)
      imgs.push(im)
      p.appendChild(im)
      p.style.left = `${set[i].x}%`
      p.style.top = `${set[i].y}%`
      p.style.width = `${set[i].w}%`
      el.appendChild(p)
      return p
    })
    const cap = div("cap")
    cap.innerHTML = capHtml(sc)
    el.appendChild(cap)
    return {
      el,
      imgs,
      update(lt) {
        const k = clamp(lt / sc.dur)
        bg.style.transform = `scale(${1.04 + 0.05 * k})`
        pols.forEach((p, i) => {
          const e = easeOut(clamp((lt - 0.55 * i - 0.1) / 1.0))
          const float = Math.sin(lt * 0.8 + i * 1.7) * 0.7
          p.style.opacity = e
          p.style.transform = `translate3d(0,${((1 - e) * -16 + float).toFixed(2)}%,0) rotate(${(set[i].r + (1 - e) * -7).toFixed(2)}deg) scale(${(1.1 - 0.1 * e).toFixed(3)})`
        })
        const o = easeOut(clamp((lt - 1.9) / 1.0))
        cap.style.opacity = o
        cap.style.transform = `translateY(${((1 - o) * 26).toFixed(2)}%)`
      }
    }
  }

  function mkDate(sc) {
    const el = div("show-scene show-date")
    el.innerHTML = `
      <p class="d-kicker">${esc(sc.kicker)}</p>
      <h2 class="d-title">${esc(sc.title)}</h2>
      <i class="show-flourish"></i>
      <p class="d-head">${esc(sc.headWord)}</p>
      <p class="d-num"><b>0</b><span>${esc(sc.label)}</span></p>
      <p class="d-sub">${esc(sc.sub)}</p>`
    const q = (s) => el.querySelector(s)
    const kicker = q(".d-kicker")
    const title = q(".d-title")
    const fl = q(".show-flourish")
    const headEl = q(".d-head")
    const num = q(".d-num")
    const numB = q(".d-num b")
    const sub = q(".d-sub")
    const fade = (node, at, span) => {
      const o = easeOut(clamp((lt0 - at) / (span || 0.9)))
      node.style.opacity = o
      node.style.transform = `translateY(${((1 - o) * 14).toFixed(2)}px)`
    }
    let lt0 = 0
    return {
      el,
      imgs: [],
      update(lt) {
        lt0 = lt
        fade(kicker, 0.3)
        fade(title, 0.8)
        const f = easeOut(clamp((lt - 1.4) / 1.0))
        fl.style.opacity = f
        fl.style.transform = `scaleX(${f})`
        fade(headEl, 2.0)
        fade(num, 2.3)
        const v = Math.round(sc.to * easeOut(clamp((lt - 2.5) / 2.3)))
        if (numB._v !== v) {
          numB._v = v
          numB.textContent = v
        }
        fade(sub, 4.3, 1.0)
      }
    }
  }

  function mkWords(sc) {
    const el = div("show-scene show-words")
    let bg = null
    if (sc.img) {
      bg = mkImg("bg", sc.img, "thumb", false)
      el.appendChild(bg)
    }
    el.appendChild(div("veil"))
    const text = div("w-text")
    const chars = Array.from(sc.text).map((ch) => {
      const s = document.createElement("span")
      s.className = "c"
      s.textContent = ch
      text.appendChild(s)
      return s
    })
    const stamp = div("w-stamp")
    stamp.textContent = sc.stamp
    el.append(text, stamp)
    const cps = 11
    return {
      el,
      imgs: [],
      update(lt) {
        const k = clamp(lt / sc.dur)
        if (bg) bg.style.transform = `scale(${1.05 + 0.06 * k})`
        chars.forEach((c, j) => {
          const o = clamp((lt - 1.2 - j / cps) / 0.6)
          if (c._o !== o) {
            c._o = o
            c.style.opacity = o
          }
        })
        stamp.style.opacity = easeOut(clamp((lt - 1.2 - chars.length / cps) / 1.0)) * 0.9
      }
    }
  }

  function mkMosaic(sc) {
    const el = div("show-scene show-mosaic")
    const grid = div("tiles")
    const tiles = sc.tiles.map((t) => {
      const cell = div("tile")
      const im = mkImg("", t.img, "thumb", false)
      cell.appendChild(im)
      grid.appendChild(cell)
      return { cell, t }
    })
    const cover = div("m-cover")
    const cim = mkImg("", sc.cover, "full", true)
    cover.appendChild(cim)
    const line = div("m-line")
    line.textContent = sc.line
    el.append(grid, cover, line)
    return {
      el,
      imgs: [cim],
      update(lt) {
        tiles.forEach((o) => {
          const e = easeOut(clamp((lt - 0.4 - o.t.delay) / 0.7))
          o.cell.style.opacity = e
          o.cell.style.transform = `scale(${(0.7 + 0.3 * e).toFixed(3)})`
        })
        const g = easeInOut(clamp((lt - 5.2) / 3.0))
        grid.style.transform = `scale(${(1 - 0.16 * g).toFixed(3)})`
        grid.style.filter = `brightness(${(1 - 0.62 * g).toFixed(3)}) saturate(${(1 - 0.35 * g).toFixed(3)})`
        const c = easeInOut(clamp((lt - 5.6) / 3.0))
        cover.style.opacity = c
        cover.style.transform = `scale(${(0.78 + 0.22 * c).toFixed(3)})`
        line.style.opacity = easeOut(clamp((lt - 8.8) / 1.4))
      }
    }
  }

  function mkStats(sc) {
    const el = div("show-scene show-stats")
    const rows = sc.rows.map((r) => {
      const row = div("s-row")
      row.innerHTML = `<b>0</b><span>${esc(r.label)}</span>`
      el.appendChild(row)
      return { row, b: row.querySelector("b"), r }
    })
    return {
      el,
      imgs: [],
      update(lt) {
        rows.forEach((o, i) => {
          const at = 0.6 + i * 1.1
          const e = easeOut(clamp((lt - at) / 0.9))
          o.row.style.opacity = e
          o.row.style.transform = `translateY(${((1 - e) * 18).toFixed(2)}px)`
          const v = Math.round(o.r.to * easeOut(clamp((lt - at) / 2.2)))
          if (o.b._v !== v) {
            o.b._v = v
            o.b.textContent = v
          }
        })
      }
    }
  }

  const FACTORY = { card: mkCard, photo: mkPhoto, pol: mkPol, date: mkDate, words: mkWords, mosaic: mkMosaic, stats: mkStats }

  // ───────────────────────── 花瓣（时间的纯函数） ─────────────────────────
  const PETAL_COLORS = [[226, 205, 238], [214, 188, 230], [240, 214, 232], [232, 200, 220]]
  const GOLD = [214, 184, 132]

  function makePetals(n) {
    const r = rng(7120)
    return Array.from({ length: n }, (_, i) => {
      const dust = r() < 0.3
      return {
        dust,
        x: r(),
        y: r(),
        size: dust ? 1.1 + r() * 1.3 : 0.9 + r() * 0.9,
        vy: dust ? 0.012 + r() * 0.012 : 0.02 + r() * 0.028,
        sway: 0.02 + r() * 0.05,
        ss: 0.35 + r() * 0.45,
        ph: r() * 6.28,
        rot: r() * 6.28,
        spin: (r() - 0.5) * 1.4,
        flip: r() * 6.28,
        fs: 0.8 + r() * 1.0,
        alpha: dust ? 0.35 + r() * 0.35 : 0.3 + r() * 0.3,
        color: dust ? GOLD : PETAL_COLORS[Math.floor(r() * PETAL_COLORS.length)],
        rank: i / n
      }
    })
  }

  function drawPetals(ctx, list, t, W, H, level) {
    ctx.clearRect(0, 0, W, H)
    const u = W / 100
    list.forEach((p) => {
      if (p.rank > level) return
      const fadeIn = clamp((level - p.rank) / 0.12)
      const cycle = H + 80
      let y = (p.y * cycle + p.vy * H * t) % cycle
      if (y < 0) y += cycle
      y -= 40
      const x = p.x * W + Math.sin(t * p.ss + p.ph) * p.sway * W
      const a = p.alpha * fadeIn
      if (p.dust) {
        const tw = 0.55 + 0.45 * Math.sin(t * 2.2 + p.ph)
        ctx.beginPath()
        ctx.arc(x, y, p.size * u * 0.45, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(${p.color[0]},${p.color[1]},${p.color[2]},${a * tw})`
        ctx.shadowColor = `rgba(${p.color[0]},${p.color[1]},${p.color[2]},0.8)`
        ctx.shadowBlur = u * 1.6
        ctx.fill()
        ctx.shadowBlur = 0
        return
      }
      const s = p.size * u * 1.9
      const squash = Math.max(0.25, Math.abs(Math.cos(p.flip + t * p.fs)))
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(p.rot + t * p.spin)
      ctx.scale(1, squash)
      ctx.beginPath()
      ctx.moveTo(0, -s)
      ctx.bezierCurveTo(s * 0.9, -s * 0.7, s * 0.8, s * 0.6, 0, s)
      ctx.bezierCurveTo(-s * 0.8, s * 0.6, -s * 0.9, -s * 0.7, 0, -s)
      ctx.closePath()
      const c = p.color
      const g = ctx.createLinearGradient(0, -s, 0, s)
      g.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${a})`)
      g.addColorStop(1, `rgba(${c[0] - 20},${c[1] - 24},${c[2] - 10},${a * 0.8})`)
      ctx.fillStyle = g
      ctx.fill()
      ctx.restore()
    })
  }

  function petalLevel(keys, t) {
    if (!keys.length) return 0.4
    if (t <= keys[0][0]) return keys[0][1]
    for (let i = 1; i < keys.length; i++) {
      if (t <= keys[i][0]) {
        const k = (t - keys[i - 1][0]) / Math.max(0.001, keys[i][0] - keys[i - 1][0])
        return lerp(keys[i - 1][1], keys[i][1], easeInOut(clamp(k)))
      }
    }
    return keys[keys.length - 1][1]
  }

  // ───────────────────────── 引擎：render(t) ─────────────────────────
  const LOOK = 14 // 提前多少秒开始加载后面的照片

  function createEngine(host, tl, opts) {
    const o = opts || {}
    const stage = div("show-stage")
    const layers = div("show-layers")
    const canvas = document.createElement("canvas")
    canvas.className = "show-petals"
    const vig = div("show-vignette")
    stage.append(layers, canvas, vig)
    host.appendChild(stage)
    const ctx2d = canvas.getContext("2d")
    const petals = makePetals(CFG.petals)
    let W = 0
    let H = 0
    let dpr = 1

    function layout() {
      const vw = host.clientWidth || window.innerWidth
      const vh = host.clientHeight || window.innerHeight
      if (o.fill) {
        W = vw
        H = vh
      } else if (vw / vh > 9 / 16) {
        H = vh
        W = Math.round((vh * 9) / 16)
      } else {
        W = vw
        H = vh
      }
      dpr = o.dpr || Math.min(window.devicePixelRatio || 1, 2)
      stage.style.width = `${W}px`
      stage.style.height = `${H}px`
      stage.style.setProperty("--u", `${W / 100}px`)
      canvas.width = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
      canvas.style.width = `${W}px`
      canvas.style.height = `${H}px`
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    layout()

    const mounted = new Map()

    function mount(sc) {
      if (mounted.has(sc.id)) return mounted.get(sc.id)
      const m = FACTORY[sc.kind](sc)
      m.el.style.opacity = 0
      layers.appendChild(m.el)
      mounted.set(sc.id, m)
      return m
    }
    function unmount(sc) {
      const m = mounted.get(sc.id)
      if (!m) return
      m.el.remove()
      mounted.delete(sc.id)
    }

    function mountWindow(t, look) {
      tl.scenes.forEach((sc) => {
        const end = sc.start + sc.dur
        if (t >= sc.start - look && t <= end + 0.2) mount(sc)
        else if (t > end + 2.5) unmount(sc)
      })
    }

    // strict=true（导出视频）：连背景虚化图也要等加载好，这样每一帧都完整
    function ready(t, ahead, strict) {
      let ok = true
      tl.scenes.forEach((sc) => {
        if (t + ahead < sc.start || t > sc.start + sc.dur) return
        const m = mounted.get(sc.id)
        if (!m) {
          ok = false
          return
        }
        const list = strict ? Array.from(m.el.querySelectorAll("img")) : m.imgs
        if (list.some((im) => (strict || im._req) && !im._ok)) ok = false
      })
      return ok
    }

    function render(t) {
      mountWindow(t, LOOK)
      tl.scenes.forEach((sc) => {
        const m = mounted.get(sc.id)
        if (!m) return
        const lt = t - sc.start
        if (lt < -0.001 || lt > sc.dur + 0.001) {
          if (m.el.style.display !== "none") m.el.style.display = "none"
          return
        }
        if (m.el.style.display === "none") m.el.style.display = ""
        const a = Math.min(sc.fi > 0 ? clamp(lt / sc.fi) : 1, sc.fo > 0 ? clamp((sc.dur - lt) / sc.fo) : 1)
        m.el.style.opacity = easeInOut(a)
        m.update(lt)
      })
      drawPetals(ctx2d, petals, t, W, H, petalLevel(tl.petalKeys, t))
    }

    function destroy() {
      mounted.clear()
      stage.remove()
    }

    return { stage, layout, render, ready, mountWindow, destroy, size: () => ({ W, H }) }
  }

  // ───────────────────────── 网页播放器 ─────────────────────────
  function play(options) {
    const snap = options.snapshot
    const tl = build(snap, options.cfg)
    const host = div("show-root")
    document.body.appendChild(host)
    document.body.classList.add("is-showing")
    const engine = createEngine(host, tl)
    const audio = options.audio || null
    const prior = audio ? { vol: audio.volume, muted: audio.muted, paused: audio.paused } : null

    const ui = div("show-ui")
    ui.innerHTML = `
      <div class="ui-top">
        <span class="ui-chap" id="show-chap"></span>
        <span class="ui-btns">
          <button type="button" class="ui-btn" data-show="mute" aria-label="静音">♪</button>
          <button type="button" class="ui-btn" data-show="exit">自己翻 ›</button>
        </span>
      </div>
      <div class="ui-center" id="show-center"></div>
      <div class="ui-wait" id="show-wait">正在把照片一张张摆好…</div>
      <div class="ui-bar"><i id="show-bar"></i></div>
      <div class="ui-end hidden" id="show-end">
        <button type="button" class="ui-pill" data-show="browse">现在，自己慢慢翻</button>
        <button type="button" class="ui-pill ghost" data-show="again">再看一遍</button>
      </div>`
    engine.stage.appendChild(ui)
    const $ = (id) => ui.querySelector(id)
    const chapEl = $("#show-chap")
    const barEl = $("#show-bar")
    const waitEl = $("#show-wait")
    const centerEl = $("#show-center")
    const endEl = $("#show-end")

    const T = tl.duration
    let t = 0
    let paused = false
    let buffering = true
    let ended = false
    let raf = 0
    let last = performance.now()
    let alive = true
    let muted = !!options.muted
    let lastChap = ""
    if (muted) ui.querySelector('[data-show="mute"]').classList.add("off")

    function chapterAt(x) {
      let name = ""
      tl.chapters.forEach((c) => {
        if (x >= c.start - 0.001) name = c.name
      })
      return name
    }

    function audioSync(force) {
      if (!audio) return
      const env = clamp(t / 3) * clamp((T - t) / 5)
      audio.volume = clamp(0.92 * env)
      audio.muted = muted
      const want = !paused && !buffering && !ended
      if (want) {
        if (audio.paused || force) {
          if (force && isFinite(audio.duration) && t < audio.duration) {
            try {
              audio.currentTime = t
            } catch (e) {}
          }
          const p = audio.play()
          if (p && p.catch) p.catch(() => {})
        }
      } else if (!audio.paused) {
        audio.pause()
      }
    }

    function frame(now) {
      if (!alive) return
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      engine.mountWindow(t, LOOK)
      const ok = engine.ready(t, 0.35)
      const wasBuffering = buffering
      buffering = !ok
      if (!paused && !buffering && t < T) t = Math.min(T, t + dt)
      if (wasBuffering !== buffering) audioSync(true)
      engine.render(t)
      audioSync(false)
      barEl.style.width = `${(t / T) * 100}%`
      waitEl.classList.toggle("on", buffering && !paused)
      const name = chapterAt(t)
      if (name !== lastChap) {
        lastChap = name
        chapEl.textContent = name === "序" ? "" : name
      }
      if (t >= T && !ended) {
        ended = true
        endEl.classList.remove("hidden")
        audioSync(false)
      }
    }

    function seek(x) {
      t = clamp(x, 0, T - 0.01)
      ended = false
      endEl.classList.add("hidden")
      engine.mountWindow(t, LOOK)
      audioSync(true)
    }

    function togglePause() {
      if (ended) return
      paused = !paused
      host.classList.toggle("is-paused", paused)
      centerEl.textContent = paused ? "❚❚" : ""
      audioSync(false)
    }

    function jump(dir) {
      const starts = tl.chapters.map((c) => c.start)
      if (dir > 0) {
        const next = starts.find((s) => s > t + 0.5)
        seek(next === undefined ? T - 0.02 : next)
      } else {
        const prev = starts.filter((s) => s < t - 2.5).pop()
        seek(prev === undefined ? 0 : prev)
      }
    }

    function close(why) {
      if (!alive) return
      alive = false
      cancelAnimationFrame(raf)
      window.removeEventListener("resize", onResize)
      document.removeEventListener("keydown", onKey)
      document.removeEventListener("visibilitychange", onVis)
      if (audio && prior) {
        audio.muted = prior.muted
        audio.volume = prior.vol
      }
      engine.destroy()
      host.remove()
      document.body.classList.remove("is-showing")
      if (options.onExit) options.onExit(why)
    }

    function onResize() {
      engine.layout()
    }
    function onKey(e) {
      if (e.key === " " || e.key === "Spacebar") {
        e.preventDefault()
        togglePause()
      } else if (e.key === "Escape") close("exit")
      else if (e.key === "ArrowRight") jump(1)
      else if (e.key === "ArrowLeft") jump(-1)
    }
    function onVis() {
      if (document.hidden && !paused && !ended) togglePause()
    }

    host.addEventListener("click", (e) => {
      const b = e.target.closest("[data-show]")
      if (!b) {
        if (!ended) togglePause()
        return
      }
      e.stopPropagation()
      const act = b.dataset.show
      if (act === "exit") close("exit")
      else if (act === "browse") close("browse")
      else if (act === "again") {
        paused = false
        host.classList.remove("is-paused")
        centerEl.textContent = ""
        seek(0)
      } else if (act === "mute") {
        muted = !muted
        b.classList.toggle("off", muted)
        audioSync(false)
      }
    })
    window.addEventListener("resize", onResize)
    document.addEventListener("keydown", onKey)
    document.addEventListener("visibilitychange", onVis)

    if (audio) {
      audio.volume = 0
      try {
        audio.currentTime = 0
      } catch (e) {}
    }
    engine.mountWindow(0, LOOK)
    raf = requestAnimationFrame(frame)
    return { close, seek, duration: T, timeline: tl }
  }

  // ───────────────────────── 导出：逐帧取画面 ─────────────────────────
  // 给 _tools/export-show.js 用：页面里不跑时钟，由外面一帧一帧喊 seek(t)。
  function exportMode(options) {
    const tl = build(options.snapshot, options.cfg)
    const host = div("show-root is-export")
    document.body.appendChild(host)
    document.body.classList.add("is-showing", "show-export")
    const engine = createEngine(host, tl, { fill: true, dpr: options.dpr || 2 })
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    async function seek(t) {
      engine.mountWindow(t, LOOK)
      engine.render(t)
      const t0 = Date.now()
      while (!engine.ready(t, 0.01, true) && Date.now() - t0 < 30000) {
        await sleep(40)
        engine.mountWindow(t, LOOK)
      }
      engine.render(t)
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      return true
    }
    return { duration: tl.duration, timeline: tl, seek, size: engine.size }
  }

  const api = { CFG, COPY, build, play, exportMode, pickLine, pickQuote, imagesOf }
  root.Show = api
  if (typeof module !== "undefined" && module.exports) module.exports = api
})(typeof window !== "undefined" ? window : globalThis)

// 放映：把整个网站放映成一部短片。
//
// 设计要点
// 1) 每次放映都用一个"随机种子"从全部内容里抽一批出来、随机组合，所以每次看到的都不一样；
//    网址后面加 ?seed=123 可以固定某一种组合，点"换一种组合再看一遍"会换新的。
// 2) 所有文字都叠在照片上，不会出现没有配图的纯文字页。
// 3) 每一帧画面都是"时间 t"的纯函数（render(t)），所以网页里实时播放，
//    和导出成视频逐帧截图，看到的是同一部片子。
// 4) 时间线（build）只读一份"快照"数据，不碰页面其它逻辑，Node 里也能跑，方便检查文案。
// 5) 文案集中在下面的 COPY 里，想改字只改这一处。
;(function (root) {
  "use strict"

  // ───────────────────────── 可调参数 ─────────────────────────
  const CFG = {
    photoScenes: 12, // 主线里"一组照片"的幕数（每幕可能是单张、多张拼贴或相册）
    montages: 3, // 主线里额外穿插几幕"四宫格"，让更多照片露面
    videoScenes: 3, // 主线里最多放几段视频
    wallCards: 24, // "信的全集"一页摆得下多少封；信再多，多出来的就错开叠在前面的信上面
    letterScenes: 3, // 每次抽几条"想你"的一句话，穿插在后半段（每次随机抽不同的）
    letterPapers: 3, // 另外抽几封"信笺"：把我写的一整段话，在信纸上一个字一个字写出来
    paperChars: 110, // 每封信笺最多多少字
    skyLines: 44, // "字句星河"里最多升起多少句
    letterChars: 34, // "想你"每条最多摘多少字
    dateScenes: 3, // 最多放几个纪念日（见面、在一起固定在故事里对应的位置，其余的放中后段）
    catalogTitles: 64, // "全集"里最多同时飘出多少个故事标题
    skipDates: ["分手", "王荣钢"], // 纪念日里标题含这些字的，不放进放映
    skipEntryIds: ["e_mtwzoocz_oer6x", "e_mtx04ry3_191r3", "e_mtx07lg6_kq25y"], // 不想放进放映的"我们"里的照片集 id（现在是「一把雨伞」「爱屋及乌」）；整条都不会出现，也不计入全集
    skipLetterIds: [], // 不想放进放映的"想你"条目 id
    coverEntryId: "", // 尾声汇成的那张大图，想指定某一组照片就填它的 id；留空则自动挑合照
    seed: 0, // 0 = 每次随机；填一个数字 = 固定这一种组合
    petals: 34
  }

  // ───────────────────────── 文案 ─────────────────────────
  const COPY = {
    // 开场白，每次随机用其中一种
    // 下面凡是写成数组的，每次放映都会随机挑其中一种；想加一套，往数组里补一条就行。
    openings: [
      ["紫钦，", "这里没有什么大道理。", "我只是把我们走过的路，", "认认真真地收了起来。"],
      ["紫钦，", "你看，", "我们已经走过这么多地方了。", "我都替你好好收着。"],
      ["给紫钦。", "有些话，我想用照片说。", "你慢慢看。"],
      ["紫钦，", "我把我们的日子，", "一张一张翻出来了。", "不急，你慢慢看。"],
      ["想给你看一样东西。", "不是什么大事，", "只是我们走过的这一年。"],
      ["紫钦，", "如果有一天你想起我们，", "希望你会想起这些。"],
      ["紫钦，", "我把想对你说的话，", "藏进了这些照片里。", "愿你看到的时候，", "也能听见我。"],
      ["这一年里，", "你出现过的每一个地方，", "我都舍不得忘。", "紫钦，你看。"],
      ["我不太会说漂亮话，", "所以把我们的日子，", "一张一张摆在你面前。", "紫钦，请你看看。"],
      ["夜深了，", "我又把我们的照片翻出来了。", "紫钦，", "这一次，我想让你也看看。"],
      ["紫钦，", "有一些瞬间，", "我一直替你存着。", "现在，都还给你。"],
      ["谢谢你出现在我的照片里，", "也谢谢你，", "出现在我的日子里。"],
      // 下面几种会用到你实际放进来的内容（天数、照片数、信的数量、字数）
      ["紫钦，", "从遇见你那天算起，", "已经 {days} 天了。", "我还是记得很清楚。"],
      ["紫钦，", "这里有 {photos} 张照片，", "{letters} 封写给你的信。", "每一样，都是我舍不得丢的。"],
      ["紫钦，", "我把 {photos} 张照片，", "和 {chars} 个字，", "都留在了这里。", "你慢慢看。"],
      ["这是我写给你的，", "第 {nextLetter} 封信。", "只不过这一次，", "我用照片和音乐来写。"]
    ],
    title: {
      main: ["给　紫钦"],
      sub: ["一本只写给你的册子", "我们这一年的小小纪念册", "把日子，一页一页收好", "只给你一个人看", "写给紫钦的一封长信", "没寄出的话，都在这里", "关于你的，我都记得", "一年的光，一页一页"]
    },
    // 故事从"第一次见面"讲起，没有章节标题；一件事接着一件事，中间用这些轻轻的衔接词连起来
    firstKicker: ["你递来的第一张照片", "故事，从这一张开始", "最初的那一张", "你随手发来的那张照片"],
    firstPhotoLine: ["原来最小的一件事，也值得记一辈子。", "那时候，我还不知道这是个开始。", "它并不特别，却是我们的起点。", "我当时没想到，这一张会陪我走这么远。"],
    connectors: ["后来", "还有一次", "你还记得吗", "再后来", "那阵子", "有一天", "慢慢地", "那些日子", "再往后", "说起来", "对了", "那天", "不知不觉", "转眼", "有时候", "有一回"],
    // 照片里的内容和这些词对得上时，衔接语换成贴着内容的那一句（每次放映不重复用同一句）
    topics: [
      [/吃|饭|餐|蛋糕|烤|冰激凌|好吃|排骨|鸭腿|山姆|寿喜|美食|馋|猪头/, ["有一顿饭，我记到现在", "那些一起吃过的好东西", "你吃饭的样子，我也想收藏", "好吃的东西，我总想分你一半"]],
      [/礼物|伴手礼|买给你|给你买|送你|送给|耳机|钱包|雨伞|生日|贺卡|花束/, ["给你挑礼物的时候，心里全是你", "想送你的，从来不止这一件", "我喜欢给你买东西的那种开心"]],
      [/拍|相机|镜头|壁纸|合照|自拍/, ["镜头里的你，总是最好看的", "我想把你的样子，都留下来", "按下快门的时候，我想的都是你"]],
      [/小九|猫|咪/, ["说到它，我又想笑了", "有它在的画面，总是软软的"]],
      [/信|写下|手写|文字/, ["有些话，写出来比说出来更真", "字里行间，都是我"]],
      [/上海|广州|武汉|苏州|泰国|机场|飞机|异地|出差|赶路/, ["隔着很远的路，也想见你", "每一次奔向你，路都不算远", "路再远，也想见你一面"]],
      [/笑|开心|臭美|可爱|搞笑|活泼|哈哈/, ["你笑起来，日子就亮了", "你开心，我就开心", "你的笑，我怎么都看不够"]],
      [/想你|舍不得|不舍|分别|想哭|心疼/, ["有些时刻，心会轻轻疼一下", "舍不得的，从来不止一次"]],
      [/好看|漂亮|旗袍|裙|衣|紫色|端庄|美女/, ["你穿什么，都好看", "原来“好看”，是有具体样子的", "你站在那里，就是风景"]],
      [/健身|自律|努力|练/, ["认真生活的你，真的很迷人"]],
      [/第一次|初次/, ["有很多第一次，我都记着", "每一个第一次，都因为是你"]]
    ],
    // 有的照片没有配字时，偶尔补上一句
    silentLine: ["这一张，我没写字。", "有些画面，不需要解释。", "不用多说，你看就知道。", "照片替我说了。"],
    // 看完一段回忆，接着出现"此刻的我"：
    letterKickers: ["此刻，我想起了这些", "翻到这里，我又想你了", "写到这儿，忽然很想你", "看着看着，就想你了", "夜深了，我又想起你", "这一页，我看了很久", "翻到这里，心里软了一下", "忽然很想把这句话说给你听", "写下这句的时候，我在想你"],
    catalog: {
      kick: ["我们的故事，一共有", "数了数，我们留下的故事有", "翻了一遍才发现，我们的故事有", "原来，我们已经有了", "一页一页数下来，故事有"],
      unit: "个"
    },
    dateLine: [
      [/见面|初见|认识/, ["那一天起，日子开始有了颜色。", "原来遇见你，是这样一个普通的日子。", "后来我常常想，那天的风都是甜的。", "我至今记得，你走过来的样子。", "有些相遇，当时只道是寻常。"]],
      [/表白|在一起|恋爱|官宣/, ["那一天，我把整颗心都交给了你。", "那天说出口的话，我一个字都没有忘。", "那一天，是我最勇敢的一天。", "你说好的那一刻，我觉得全世界都在笑。", "原来幸福，是有声音的。"]],
      [/生日/, ["愿你那天一切都好，蛋糕是紫色的。", "愿你每一年的今天，都被人好好宠着。", "生日快乐，愿你永远被偏爱。", "愿你许的每一个愿，都有回音。"]],
      [/./, ["我记得。", "这一天，我记得很清楚。", "有些日子，我从来没有忘。", "这一天，我悄悄留着。"]]
    ],
    letterFallback: [
      "这一天，我还是很想你。", "这一夜，也是想你的一夜。", "有些话说不出口，就写在这里。", "今天的我，也在想你。",
      "想你这件事，我一直没学会放下。", "我把想你的话，一句一句存了下来。", "有些心意，不说你也许不知道。",
      "不说出口的话，我都写给了你。", "想你的时候，我就写一点。", "今天也是，很想你的一天。", "我把对你的想念，折成了字。"
    ],
    mosaicLine: ["每一张，我都认真看过。", "每一张，我都舍不得删。", "这些，都是我们的日子。", "每一张里，都有你。", "我把它们，都认认真真留着。", "这么多张，都是我们的光。"],
    // 收尾的话，每次随机用其中一种
    closings: [
      ["我知道，有些路走着走着，就散了。", "可这些日子是真的，", "你笑起来的样子，也是真的。", "遇见你，是我这一年里，最好的事。"],
      ["谢谢你，把这些日子借给我。", "不管以后怎样，", "我都会记得你笑起来的样子。", "遇见你，是我这一年里，最好的事。"],
      ["不用回答我什么。", "我只是想让你知道，", "这些日子，我一天也没有忘。"],
      ["写了这么多，翻了这么多，", "说到底，只有一句：", "谢谢你，来过我的生活。"],
      ["这一年，有笑，有泪，", "也有很多很多的你。", "我都好好收着了。"],
      ["时间会带走很多东西，", "但带不走，", "我们在一起时，笑过的每一个瞬间。"],
      ["我不知道你会不会看到这里，", "但我想，", "只要有一个人认真地爱过，", "这些日子，就不算白过。"],
      ["谢谢你，让我知道，", "原来我可以这样，", "把一个人放在心上。"],
      ["我把最好的那些，", "都留在了这里。", "愿你想起的时候，", "心里是暖的。"],
      ["愿你知道，", "有人这样真心地，", "爱着你。"],
      // 下面几种会引用你自己写过的话、或数一数你放进来的东西
      ["我曾经写下过一句：", "“{myline}”", "过了这么久，", "我现在，还是这样想。"],
      ["这一路，我写下了", "{chars} 个字，", "留下了 {photos} 张照片。", "说来说去，只有一个意思：", "我很珍惜你。"],
      ["这 {days} 天里，", "有好多好多的瞬间，", "我都在心里，对你说过一遍。", "现在，把它们都放在这里了。"],
      ["{letters} 封信，{photos} 张照片，", "都是我认认真真留下的。", "你若愿意，就当作，", "一份迟到的、很长的情话。"]
    ],
    ending: {
      main: ["愿你被这个世界温柔以待。", "愿你一路平安，万事顺遂。", "愿你每天，都有值得开心的事。", "愿你想要的，都慢慢来到。", "愿所有的好运，都认得你。", "愿你岁岁平安，处处温柔。"],
      sign: ["荣钢", "想你的荣钢", "爱你的荣钢"]
    },
    // 信笺：把我写的一段话，像一封信那样慢慢写出来
    paper: {
      hello: ["紫钦：", "亲爱的紫钦：", "写给紫钦：", "紫钦大人：", "我的紫钦："],
      sign: ["荣钢", "想你的荣钢", "你的荣钢"],
      seal: "钦"
    },
    // 信的全集：写过的每一封信，一封一封摆出来，数一数一共有多少
    wall: {
      kick: ["我一共写了", "写给你的信，一共有", "这些日子，我写了"],
      unit: "封",
      // 某封信的标题不适合放（讲工作、带怨气……）时，换成这些
      titleFallback: ["想你的这一天", "没寄出的话", "今天的心事", "夜里写的字", "写给你的话", "藏在心里的话"],
      sub: ["每一封，都是写给你的。", "每一封，我都写得很认真。", "纸短情长，怎么写也写不完。", "写给你的字，一个也没有少。"]
    },
    // 字句星河：我写的那么多句想你，像星星一样一句一句升起来
    sky: {
      kick: ["这些日子，我写下了", "想你的时候，我一共写了", "悄悄地，我写下了"],
      unit: "个字",
      sub: ["每一个字，都是想你。", "每一个字，都是没来得及说的话。", "字很多，心意只有一个。", "这些字，每一个都朝着你。"]
    }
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
  // 带这些词的片段一律不放：太沉重、讲工作、或带英文缩写（别人看不懂）
  const BLOCK = /不再是|挽留|离开我|回到我|跳河|一了百了|自杀|解脱|崩溃|领导|同事|工位|导师|项目|公司|加班|绩效|老板|团队|党建|工作|出差|客户|诉求|克服|干好|活干|[a-zA-Z]{2,}|[“”"「」]/

  // 从一段话里挑出最像"心里话"的一小段：
  // 原文常常是一整段逗号连着的长句，所以按分句滑动取 1~3 个分句，挑得分最高的窗口。
  // meta 可选：返回 { score, blocked }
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

  // 照片下面的一句话：先取第一句，不要太长
  function pickQuote(body, max) {
    const text = cleanText(body)
    if (!text) return ""
    const first = (sentences(text).map((s) => s.trim()).filter(Boolean)[0]) || text
    return clip(first, max)
  }

  // 一封信的标题能不能放进放映：不太长，不讲工作、不带怨气、不太沉重
  const TITLE_BLOCK = /嘲讽|表扬|开完会|开会|新同事|哲学/
  // 星河里不放的句子：自我怀疑、难受、埋怨的，星河只留温柔想念
  const SKY_SKIP = /自尊|不心疼|内耗|学一学|怎么爱人|幸福关系|幸福感|难受|可怜|睡不着|没胃口|分开|努力的爱|不遗余力|能让你幸福|感知力|太差|想你走/
  function titleFits(title) {
    const s = String(title || "").trim()
    if (!s || Array.from(s).length > 13) return false
    if (BLOCK.test(s) || TITLE_BLOCK.test(s) || /[她他]/.test(s)) return false
    if (WORK_KEYS.some((k) => s.includes(k)) || SOUR_KEYS.some((k) => s.includes(k))) return false
    return true
  }

  // 信笺用：从一段话里挑一段"连着读也好看"的完整句子（2~4 句），像一封信的一小段。
  // 返回句子数组；挑不到合适的（太重、讲工作、不像对她说的）返回 null。
  function pickPassage(body, max) {
    const text = cleanText(body).replace(EMOJI, "")
    const sents = sentences(text).map((s) => s.trim()).filter(Boolean)
    const ok = sents.map((s) => !BLOCK.test(s) && !/[她他]/.test(s) && Array.from(s).length >= 6)
    let best = null
    let bestScore = 0
    for (let i = 0; i < sents.length; i++) {
      if (!ok[i]) continue
      let len = 0
      let sum = 0
      const out = []
      for (let j = i; j < Math.min(sents.length, i + 4); j++) {
        if (!ok[j]) break
        const n = Array.from(sents[j]).length
        if (len + n > max) break
        len += n
        sum += lineScore(trimEnd(sents[j]))
        out.push(sents[j])
        if (len >= 28) {
          const mean = sum / out.length
          const score = mean + Math.min(out.length, 3) * 0.6
          if (mean >= 1.5 && score > bestScore) {
            bestScore = score
            best = out.slice()
          }
        }
      }
    }
    return best
  }

  // 一共写了多少个字（不算空白和表情）
  function countChars(text) {
    return Array.from(cleanText(text).replace(EMOJI, "").replace(/\s+/g, "")).length
  }

  function withCommas(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",")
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
  // 把一组文字依次排开：每一行在上一行写完之后再停一小会儿出现
  function seqLines(texts, opt) {
    const o = Object.assign({ cps: 7, gap: 0.9, start: 0.9 }, opt || {})
    let at = o.start
    return texts.map((text, i) => {
      const line = { text, at }
      if (o.sizes && o.sizes[i]) line.size = o.sizes[i]
      if (o.gold && o.gold[i]) line.gold = true
      at += Array.from(text).length / o.cps + o.gap
      return line
    })
  }

  function linesEnd(lines, cps) {
    let end = 0
    lines.forEach((l) => {
      const c = l.cps || cps
      end = Math.max(end, l.at + (l.flourish ? 1.2 : Array.from(l.text || "").length / c + 0.5))
    })
    return end
  }

  function build(snap, opt) {
    const cfg = Object.assign({}, CFG, opt || {})
    const seed = (Number(cfg.seed) >>> 0) || (Math.floor(Math.random() * 4294967295) >>> 0) || 1
    const R = rng(seed)
    const pick = (arr) => arr[Math.floor(R() * arr.length)]
    const shuffle = (arr) => {
      const a = arr.slice()
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(R() * (i + 1))
        const t = a[i]
        a[i] = a[j]
        a[j] = t
      }
      return a
    }
    const now = snap.now || Date.now()

    // 同一张照片（地址相同，或文件名和大小相同）只算一张，免得放映时反复出现
    const keyOf = (im) => (im && (im.key || im.src)) || ""
    const seenPhoto = new Set()
    const entries = (snap.entries || [])
      .filter((e) => !cfg.skipEntryIds.includes(e.id))
      .sort((a, b) => a.at - b.at)
      .map((e) => ({
        id: e.id, title: e.title, body: e.body, at: e.at,
        stills: (e.images || []).filter((i) => {
          if (!i || i.video || !i.src) return false
          const k = keyOf(i)
          if (seenPhoto.has(k)) return false
          seenPhoto.add(k)
          return true
        }),
        vids: (e.images || []).filter((i) => i && i.video)
      }))
    const photoEntries = entries.filter((e) => e.stills.length)
    const stillPool = []
    photoEntries.forEach((e) => e.stills.forEach((im) => stillPool.push(im)))
    const videoItems = []
    entries.forEach((e) => e.vids.forEach((v) => videoItems.push({ e, v })))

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

    // ── 第一步：决定这一次放哪些内容 ──
    const used = new Set()
    const markUsed = (im) => im && used.add(keyOf(im))
    const isFree = (im) => !used.has(keyOf(im))
    // 取 n 张还没用过的照片（做背景、配图用）。整场放映里每张照片只出现一次；
    // 只有照片总数真的不够用时，才会重复。
    function fresh(n) {
      const out = shuffle(stillPool.filter(isFree)).slice(0, n)
      if (out.length < n) {
        const rest = shuffle(stillPool).filter((im) => !out.includes(im))
        while (out.length < n && rest.length) out.push(rest.shift())
      }
      out.forEach(markUsed)
      return out
    }
    function titleOf(e) {
      const t = String(e.title || "").trim()
      return t && !looksLikeDayLabel(t) ? t : ""
    }
    function entryScore(e) {
      const body = cleanText(e.body)
      let love = 0
      LOVE_KEYS.forEach((k) => {
        if (body.includes(k)) love += 1
      })
      const t = String(e.title || "").trim()
      return (t && !looksLikeDayLabel(t) ? 2 : 0) + Math.min(body.length, 120) / 40 + (e.stills.length >= 2 ? 1 : 0) + Math.min(love, 3) - (/测试/.test(t) ? 9 : 0)
    }

    const first = photoEntries.find((e) => /第一张/.test(e.title || "")) || photoEntries[0]
    if (first) markUsed(first.stills[0])
    // 尾声里汇成的那张大图，先占住，免得前面的幕把它用掉
    const allStills = stillPool
    const coverImg = pickCover(photoEntries, cfg.coverEntryId) || snap.cover || (photoEntries[photoEntries.length - 1] && photoEntries[photoEntries.length - 1].stills[0]) || allStills[0]
    markUsed(coverImg)

    // 主线：沿着我们的先后顺序，把整段故事分成若干段，每段里随机挑一组（好的更容易被挑中）
    const rest = photoEntries.filter((e) => e !== first)
    const chosen = []
    const K = Math.min(cfg.photoScenes, rest.length)
    for (let k = 0; k < K; k++) {
      const a = Math.floor((k * rest.length) / K)
      const b = Math.max(a + 1, Math.floor(((k + 1) * rest.length) / K))
      let best = rest[a]
      let bs = -1e9
      for (let i = a; i < b && i < rest.length; i++) {
        const s = entryScore(rest[i]) + R() * 2.6
        if (s > bs) {
          bs = s
          best = rest[i]
        }
      }
      chosen.push(best)
    }
    const road = chosen.map((e) => {
      const s = e.stills.filter(isFree)
      const n = s.length
      if (!n) return null
      const base = { at: e.at, title: titleOf(e), quote: pickQuote(e.body, 34), topic: `${e.title || ""} ${cleanText(e.body)}` }
      let scene
      if (n >= 4 && R() < 0.55) scene = Object.assign(base, { kind: "grid", imgs: shuffle(s).slice(0, 4), dur: 5.6 })
      else if (n >= 3) scene = Object.assign(base, { kind: "pol", imgs: shuffle(s).slice(0, 3), dur: 6.2 })
      else if (n === 2 && R() < 0.6) scene = Object.assign(base, { kind: "pol", imgs: shuffle(s).slice(0, 2), dur: 6.0 })
      else scene = Object.assign(base, { kind: "photo", img: pick(s), dir: R() < 0.5 ? 1 : -1, dur: 4.8 })
      ;(scene.imgs || [scene.img]).forEach(markUsed)
      return scene
    }).filter(Boolean)
    // 视频：随机挑几段，按它在故事里本来的先后位置放
    const videoScenes = shuffle(videoItems).slice(0, cfg.videoScenes).map((it) => ({
      kind: "video", video: it.v, title: titleOf(it.e), quote: pickQuote(it.e.body, 34), at: it.e.at, dur: 7.2, topic: `${it.e.title || ""} ${cleanText(it.e.body)}`
    }))
    const story = road.concat(videoScenes).sort((a, b) => a.at - b.at)
    // 额外的四宫格：让没被挑中的照片也露个脸，均匀穿插
    const montageScenes = []
    for (let i = 0; i < cfg.montages && stillPool.length >= 8; i++) {
      montageScenes.push({ kind: "grid", imgs: fresh(4), title: "", quote: "", at: 0, dur: 4.8, montage: true })
    }
    montageScenes.forEach((sc, i) => {
      const pos = Math.floor(((i + 0.5) * (story.length + 1)) / (montageScenes.length + 0.0001) + (R() - 0.5) * 1.5)
      story.splice(clamp(pos, 1, story.length), 0, sc)
    })

    // 在某一幕"之后"插入新的一幕
    const insertAfter = (ref, sc) => {
      const i = story.indexOf(ref)
      story.splice(i < 0 ? story.length : i + 1, 0, sc)
    }

    // 纪念日：放回故事里它本来的位置。第一次见面在最开头（下面单独放），在一起放在"表白"之后，其余的（如生日）放在中后段。
    // 背景照片都是没用过的新照片，不会和别处重复。
    const meetDate = dates.find((d) => /见面|初见|认识/.test(d.title || ""))
    const togetherDate = dates.find((d) => /表白|在一起|恋爱|官宣/.test(d.title || ""))
    const otherDates = shuffle(dates.filter((d) => d !== meetDate && d !== togetherDate))
    if (togetherDate && cfg.dateScenes >= 2) {
      let ref = story.find((s) => /表白/.test(s.title || ""))
      if (!ref) ref = story[Math.floor(story.length * 0.3)]
      insertAfter(ref, dateScene(togetherDate, now, fresh(1), pick))
    }
    otherDates.slice(0, Math.max(0, cfg.dateScenes - 2)).forEach((d, i) => {
      const ref = story[clamp(Math.floor(story.length * (0.58 + 0.12 * i)), 1, story.length - 1)]
      insertAfter(ref, dateScene(d, now, fresh(1), pick))
    })

    // ── "想你"有三种呈现 ──
    // 1) 信笺：把我写的一整段话（2~4 句），在信纸上一个字一个字写出来，放在故事讲完之后
    // 2) 一句话：穿插在后半段，看完一段回忆，接着是"此刻的我"
    // 3) 字句星河：我写的那么多句想你，像星星一样一句一句升起来，并数一数一共写了多少个字
    const passages = shuffle(letters.map((t) => ({ t, p: pickPassage(t.body, cfg.paperChars) })).filter((x) => x.p))
    const paperChosen = passages.slice(0, cfg.letterPapers).sort((a, b) => a.t.at - b.t.at)
    const paperIds = new Set(paperChosen.map((x) => x.t.id))
    const paperScenes = paperChosen.map((x) => {
      const chars = x.p.reduce((n, s) => n + Array.from(s).length, 0)
      return {
        kind: "paper", hello: pick(COPY.paper.hello), date: cnMonthDay(new Date(x.t.at)), sents: x.p, sign: pick(COPY.paper.sign),
        seal: COPY.paper.seal, letterId: x.t.id, bgs: fresh(1), cps: 10, dur: 2.4 + chars / 10 + 4.6, fi: 1.4, fo: 1.2
      }
    })

    const letterPicks = letters.filter((t) => !paperIds.has(t.id)).map((t) => {
      const meta = {}
      const line = pickLine(t.body, cfg.letterChars, meta)
      return { t, line, fallback: meta.blocked || meta.score < 2.5 }
    })
    const good = shuffle(letterPicks.filter((x) => !x.fallback))
    const weak = shuffle(letterPicks.filter((x) => x.fallback))
    const letterChosen = good.concat(weak).slice(0, Math.min(cfg.letterScenes, letterPicks.length)).sort((a, b) => a.t.at - b.t.at)
    let fbIndex = Math.floor(R() * COPY.letterFallback.length)
    const baseStory = story.slice()
    const usedRef = new Set()
    const wovenLines = new Set()
    letterChosen.forEach((x, k) => {
      let idx = Math.floor(baseStory.length * (0.4 + (0.58 * (k + 0.5)) / letterChosen.length) + (R() - 0.5) * 1.4)
      idx = clamp(idx, 1, baseStory.length - 1)
      while (usedRef.has(idx) && idx < baseStory.length - 1) idx++
      usedRef.add(idx)
      const ref = baseStory[idx]
      let line = x.line
      if (x.fallback) line = COPY.letterFallback[fbIndex++ % COPY.letterFallback.length]
      wovenLines.add(line)
      const n = Array.from(line).length
      insertAfter(ref, {
        kind: "photo", letter: true, img: fresh(1)[0], title: cnMonthDay(new Date(x.t.at)), quote: line, letterId: x.t.id, warn: x.fallback,
        kicker: pick(COPY.letterKickers), at: ref.at || 0, dir: R() < 0.5 ? 1 : -1, dur: clamp(2.4 + n / 11 + 2.2, 5.6, 8.2), fi: 1.0, fo: 1.0
      })
    })

    // 信的全集：每一封都摆出来，一封一封落下，上面写着日期和其中一句
    // 一页摆不下的，不挑着摆，而是全部都摆：多出来的信按先后顺序，错开一点叠在前面那些信上面
    const wallList = letters.slice()
    const wallCap = Math.max(3, cfg.wallCards)
    const wallRows = Math.max(1, Math.ceil(Math.min(wallList.length, wallCap) / 3))
    // 每封信都有标题和一两句话：标题用你起的名字（不合适的换成温和的备用标题），句子挑最像对她说的一小段
    let wallTitleIdx = Math.floor(R() * COPY.wall.titleFallback.length)
    let wallLineIdx = Math.floor(R() * COPY.letterFallback.length)
    const wallPos = (i) => {
      const slot = i % wallCap
      const layer = Math.floor(i / wallCap)
      const sx = layer ? (layer % 2 ? 1 : -1) * (1.2 + R() * 1.6) : 0 // 叠上去的信往左右错开一点
      const sy = layer ? (R() - 0.5) * 2.6 : 0
      return {
        x: 18 + (slot % 3) * 32 + (R() - 0.5) * 2.4 + sx,
        y: 25.5 + ((Math.floor(slot / 3) + 0.5) * 73) / wallRows + sy
      }
    }
    const wallCards = wallList.map((t, i) => {
      const meta = {}
      let text = pickLine(t.body, 22, meta)
      if (meta.blocked || meta.score < 1 || /[她他]/.test(text) || BLOCK.test(text)) text = COPY.letterFallback[wallLineIdx++ % COPY.letterFallback.length]
      const raw = String(t.title || "").trim()
      const title = titleFits(raw) ? raw : COPY.wall.titleFallback[wallTitleIdx++ % COPY.wall.titleFallback.length]
      return {
        date: cnMonthDay(new Date(t.at)), title, text,
        ...wallPos(i),
        r: (R() - 0.5) * (i < wallCap ? 7 : 11)
      }
    })

    // 字句星河：每一封想你里挑最好的几句（最多 4 句，一句比一句次一点），按写的先后升起来
    let skyLines = []
    const skyScore = new Map()
    letters.forEach((t) => {
      let rest = t.body
      for (let k = 0; k < 4; k++) {
        const meta = {}
        const line = pickLine(rest, 16, meta)
        if (meta.blocked || meta.score < (k === 0 ? 2 : 2.2)) break
        if (!/[她他]/.test(line) && !SKY_SKIP.test(line) && !wovenLines.has(line) && !skyLines.includes(line)) {
          skyLines.push(line)
          skyScore.set(line, meta.score + (/想你|爱你|永远|谢谢|珍惜/.test(line) ? 2 : 0) - Math.max(0, Array.from(line).length - 16) * 0.2)
        }
        const cut = String(rest).indexOf(line.replace(/[。！？!?]$/, ""))
        if (cut < 0) break
        rest = String(rest).slice(0, cut) + "。" + String(rest).slice(cut + line.length)
      }
    })
    if (skyLines.length > cfg.skyLines) {
      const keep = new Set(shuffle(skyLines.map((_, i) => i)).slice(0, cfg.skyLines))
      skyLines = skyLines.filter((_, i) => keep.has(i))
    }
    const totalChars = letters.reduce((n, t) => n + countChars(t.body), 0)

    // 衔接词：在一些相邻的幕之间轻轻点一句"后来""还有一次……"，让它们像一件事接着一件事
    const connectors = shuffle(COPY.connectors)
    let ci = 0
    let prevKick = true // 第一幕前面不加
    const topicUsed = new Set()
    story.forEach((sc) => {
      if (sc.kicker) {
        prevKick = true
        return
      }
      // 照片里的内容和某个话题对得上（吃的、礼物、拍照、路上……），衔接语就换成贴着内容的那一句
      if (!sc.montage && sc.topic && (!prevKick || R() < 0.3) && R() < 0.78) {
        const hit = COPY.topics.find((row) => row[0].test(sc.topic))
        const opts = hit ? hit[1].filter((v) => !topicUsed.has(v)) : []
        if (opts.length) {
          sc.kicker = pick(opts)
          topicUsed.add(sc.kicker)
          prevKick = true
          return
        }
      }
      if (!prevKick && !sc.montage && R() < 0.5) {
        sc.kicker = connectors[ci++ % connectors.length]
        prevKick = true
        return
      }
      prevKick = false
    })

    // 没有配字的照片，偶尔补上一句，免得画面冷冷清清
    const silent = shuffle(COPY.silentLine)
    let si = 0
    story.forEach((sc) => {
      if (!sc.montage && !sc.letter && !sc.quote && !sc.title && R() < 0.55) sc.quote = silent[si++ % silent.length]
    })

    // ── 按顺序排成一条连续的时间线（没有章节标题卡，只有一件事接着一件事） ──
    const scenes = []
    const chapters = []
    const petalKeys = []
    let cur = 0

    function add(scene, ov) {
      scene.start = Math.max(0, cur - (ov || 0))
      scene.fi = scene.fi === undefined ? 0.9 : scene.fi
      scene.fo = scene.fo === undefined ? 0.9 : scene.fo
      cur = scene.start + scene.dur
      scenes.push(scene)
      return scene
    }
    // 只用来给"上一段/下一段"按键定位和调整花瓣疏密，画面上不会出现
    function chapter(name, level) {
      chapters.push({ name, start: cur })
      petalKeys.push([cur, level])
    }
    // 铺在照片上的文字
    function over(lines, tail, extra) {
      const cps = (extra && extra.cps) || 7
      return Object.assign({ kind: "overlay", lines, cps, dur: linesEnd(lines, cps) + tail, bgs: [] }, extra || {})
    }

    // 文案里可以写 {days} {photos} {videos} {letters} {nextLetter} {chars} {stories} {myline}：
    // 会换成你实际放进来的东西；某个变量没有的话，用到它的那几句就不会被抽到。
    const metDays = meetDate ? Math.max(0, Math.floor((dayStart(now) - parseDate(meetDate.date)) / 86400000)) : 0
    const bestLine = Array.from(skyScore.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x[0])
    const vars = {
      days: metDays > 0 ? String(metDays) : "",
      photos: allStills.length ? String(allStills.length) : "",
      videos: videoItems.length ? String(videoItems.length) : "",
      letters: letters.length ? String(letters.length) : "",
      nextLetter: letters.length ? String(letters.length + 1) : "",
      chars: totalChars ? withCommas(totalChars) : "",
      stories: entries.length ? String(entries.length) : "",
      myline: bestLine.length ? pick(bestLine).replace(/[。！？!?，,]+$/, "") : ""
    }
    const needs = (v) => ((Array.isArray(v) ? v.join("") : String(v)).match(/\{(\w+)\}/g) || []).every((k) => vars[k.slice(1, -1)])
    const fill = (s) => String(s).replace(/\{(\w+)\}/g, (_, k) => vars[k] || "")
    const pickCopy = (arr) => {
      const ok = arr.filter(needs)
      const v = pick(ok.length ? ok : arr.filter((x) => !/\{/.test(Array.isArray(x) ? x.join("") : x)))
      return Array.isArray(v) ? v.map(fill) : fill(v)
    }

    // 序幕
    chapter("序", 0.3)
    const opening = pickCopy(COPY.openings)
    add(over(seqLines(opening, { cps: 6.5, gap: 1.0, sizes: ["lg"] }), 2.0, { bgs: fresh(3), fi: 1.6, fo: 1.2 }))
    add(over([
      { text: pick(COPY.title.main), size: "xl", at: 0.8, cps: 4 },
      { flourish: true, at: 3.2 },
      { text: pick(COPY.title.sub), size: "sm", gold: true, at: 3.8 }
    ], 1.4, { bgs: fresh(1), dur: 6.6 }))

    // 故事：先是第一次见面，接着是你递来的第一张照片，然后一路走下来
    chapter("我们的故事", 0.45)
    if (meetDate && first) add(dateScene(meetDate, now, fresh(1), pick), 0.2)
    if (first) {
      add({
        kind: "photo", img: first.stills[0], title: titleOf(first), quote: pickQuote(first.body, 36) || pick(COPY.firstPhotoLine),
        kicker: pick(COPY.firstKicker), develop: true, dir: 1, dur: 9.5, fi: 1.4, fo: 1.0
      }, 0.4)
    }
    story.forEach((sc, i) => add(sc, i === 0 ? 0.3 : 0.5))

    // 故事讲完，把心里话写出来：先是几封信，再是字句星河
    if (paperScenes.length || skyLines.length >= 5) chapter("写给你的话", 0.6)
    paperScenes.forEach((sc, i) => add(sc, i === 0 ? 0.3 : 0.4))
    if (wallCards.length >= 6) {
      const step = clamp(6.5 / wallCards.length, 0.07, 0.3)
      add({
        kind: "wall", cards: wallCards, rows: wallRows, cardH: clamp((73 * 1.77) / wallRows - 0.7, 9, 20), count: letters.length, step,
        kick: pick(COPY.wall.kick), unit: COPY.wall.unit, sub: pick(COPY.wall.sub), bgs: fresh(2),
        dur: 2.6 + wallCards.length * step + 6, fi: 1.3, fo: 1.2
      }, 0.3)
    }
    if (skyLines.length >= 5) {
      const n = skyLines.length
      const gap = clamp(17 / n, 0.45, 1.0)
      add({
        kind: "sky", lines: skyLines, gap, total: totalChars, count: letters.length, bgs: fresh(2),
        kick: pick(COPY.sky.kick), unit: COPY.sky.unit, sub: pick(COPY.sky.sub), life: 11,
        // 每句从屏幕最下方一路升到最上方；最后一句升到约一半高度就收尾（不等它爬到顶）
        dur: 3.4 + (n - 1) * gap + 4.4, fi: 1.4, fo: 1.4
      }, 0.3)
    }

    // 全集：所有故事一起出现，数一数我们有多少
    chapter("全集", 0.9)
    if (allStills.length) {
      const seenTitle = new Set()
      let titles = entries
        .map((e) => titleOf(e))
        .filter((t) => t && !/测试|分手/.test(t) && !seenTitle.has(t) && seenTitle.add(t))
      if (titles.length > cfg.catalogTitles) {
        const keep = new Set(shuffle(titles.map((_, i) => i)).slice(0, cfg.catalogTitles))
        titles = titles.filter((_, i) => keep.has(i))
      }
      const met = meetDate ? Math.max(0, Math.floor((dayStart(now) - parseDate(meetDate.date)) / 86400000)) : 0
      const bits = [`${allStills.length} 张照片`]
      if (videoItems.length) bits.push(`${videoItems.length} 段视频`)
      if (letters.length) bits.push(`${letters.length} 句想你的话`)
      const sub = [bits.join("  ·  ")]
      if (met) sub.push(`从第一次见你，已经 ${met} 天`)
      add({
        kind: "catalog", tiles: mosaicTiles(allStills, R), cover: coverImg, titles, count: entries.length, sub, line: pick(COPY.mosaicLine),
        kick: pick(COPY.catalog.kick),
        dur: 20.5 + titles.length * 0.15, fi: 1.4, fo: 1.2
      }, 0.3)
    }
    const closing = pickCopy(COPY.closings)
    add(over(seqLines(closing, { cps: 7, gap: 0.8, sizes: closing.map((_, i) => (i === closing.length - 1 ? "lgm" : "md")) }), 2.0, { bgs: fresh(4), fi: 1.4, fo: 1.2 }), 0.3)
    const d = new Date(now)
    add(over([
      { text: pick(COPY.ending.main), size: "lg", at: 1.0, cps: 5.5 },
      { flourish: true, at: 4.2 },
      { text: pick(COPY.ending.sign), size: "md", gold: true, at: 4.8 },
      { text: `${cnYear(d.getFullYear())}年${cnMonthDay(d)}`, size: "sm", at: 5.8 }
    ], 3.2, { bgs: coverImg ? [coverImg] : [], fi: 1.4, fo: 0, last: true }))

    const duration = Math.max.apply(null, scenes.map((s) => s.start + s.dur))
    petalKeys.push([duration, 0.9])
    scenes.forEach((s, i) => {
      s.id = i
      s.fi = Math.min(s.fi, s.dur / 2)
      s.fo = Math.min(s.fo, s.dur / 2)
    })
    const out = {
      seed, scenes, chapters, duration, petalKeys,
      counts: { stories: entries.length, photos: allStills.length, videos: videoItems.length, letters: letters.length }
    }
    out.fp = fingerprint(out)
    return out
  }

  // 这一种组合的"指纹"：用到了哪些照片、哪些话、什么顺序。内容一变，指纹就变。
  // 提前导出的视频带着当时的指纹；网页放映时指纹对得上，才说明"这一遍就是那个视频"。
  // 天数之类每天会变的文字（开场、日期卡、全集）不参与。
  function fingerprint(tl) {
    const key = (i) => (i && i.src ? String(i.src).split("?")[0] : "")
    const parts = tl.scenes.map((s) => {
      if (s.kind === "overlay" || s.kind === "catalog" || s.kind === "date") return s.kind
      if (s.kind === "wall") return "wall" + (s.cards || []).map((c) => `${c.title}${c.text}`).join("")
      if (s.kind === "sky") return "sky" + (s.lines || []).join("")
      return [s.kind, s.title || "", s.quote || "", s.kicker || "", key(s.img), (s.imgs || []).map(key).join(","), key(s.video), (s.sents || []).join("")].join("|")
    })
    const str = parts.join("\n")
    let h1 = 0xdeadbeef
    let h2 = 0x41c6ce57
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i)
      h1 = Math.imul(h1 ^ c, 2654435761)
      h2 = Math.imul(h2 ^ c, 1597334677)
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
    return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0")
  }

  // 尾声里汇成的那张大图：优先"我们俩"的合照；也可以用 CFG.coverEntryId 手动指定某一组
  function pickCover(entries, forcedId) {
    if (forcedId) {
      const hit = entries.find((e) => e.id === forcedId)
      if (hit) return hit.stills[0]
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
      if (e.stills.length >= 2) s += 0.5
      if (s > bestScore) {
        bestScore = s
        best = e
      }
    })
    return best ? best.stills[0] : null
  }

  function mosaicTiles(imgs, R) {
    const order = imgs.map((_, i) => i)
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(R() * (i + 1))
      const t = order[i]
      order[i] = order[j]
      order[j] = t
    }
    const count = 7 * 16
    const tiles = []
    for (let i = 0; i < count; i++) tiles.push({ img: imgs[order[i % order.length]], delay: R() * 4.4 })
    return tiles
  }

  function dateScene(d, now, bgs, pick) {
    const start = parseDate(d.date)
    const today = dayStart(now)
    const birthday = /生日/.test(d.title || "")
    let kicker
    let headWord
    let to
    const label = "天"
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
    const sub = pick(COPY.dateLine.find((row) => row[0].test(d.title || ""))[1])
    return { kind: "date", kicker, title: d.title || "", headWord, to, label, sub, bgs, dur: 6.4, fi: 0.8, fo: 0.8 }
  }

  // 一幕里要用到的图（预加载用）
  function imagesOf(scene) {
    const out = []
    if (scene.img) out.push(scene.img)
    if (scene.imgs) scene.imgs.forEach((i) => out.push(i))
    if (scene.bgs) scene.bgs.forEach((i) => out.push(i))
    if ((scene.kind === "mosaic" || scene.kind === "catalog") && scene.cover) out.push(scene.cover)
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
      // 缩好的图加载不出来时，先换原图，再换小缩略图
      if (!el._origTry && rec.orig && el.getAttribute("src") !== rec.orig) {
        el._origTry = true
        el.src = rec.orig
        return
      }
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

  // 视频：静音播放。播不了（格式不支持、加载失败）就退回成一张封面照片，不会空着。
  function mkVid(cls, rec) {
    const v = document.createElement("video")
    v.className = cls
    v.muted = true
    v.defaultMuted = true
    v.loop = true
    v.playsInline = true
    v.setAttribute("playsinline", "")
    v.setAttribute("webkit-playsinline", "")
    v.preload = "auto"
    v._ok = false
    v._req = true
    const done = () => {
      v._ok = true
    }
    v.addEventListener("loadeddata", done)
    v.addEventListener("canplay", done)
    v.addEventListener("error", () => {
      // 放映小视频出问题时，退回播原视频；原视频也不行，就只显示封面照片
      if (rec.orig && !v._fellBack) {
        v._fellBack = true
        v.src = rec.orig
        return
      }
      v._bad = true
      v.style.display = "none"
      done()
    })
    v._timer = setTimeout(() => {
      v._giveUp = true // 实在太慢，也别让整部片子一直等
      done()
    }, 20000)
    v.src = rec.src
    return v
  }

  function buildLines(lines, parent) {
    const rows = lines.map((l) => {
      if (l.flourish) {
        const f = document.createElement("i")
        f.className = "show-flourish"
        parent.appendChild(f)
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
      parent.appendChild(row)
      return { l, chars }
    })
    return function update(lt, defCps) {
      rows.forEach((r) => {
        if (r.f) {
          const k = easeOut(clamp((lt - r.l.at) / 1.2))
          r.f.style.opacity = k
          r.f.style.transform = `scaleX(${k})`
          return
        }
        const cps = r.l.cps || defCps || 7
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

  // 文字后面的照片背景：几张照片慢慢叠化，轻轻推近
  function mkBackdrop(recs, dur) {
    const el = div("show-backdrop")
    const n = recs.length
    const layers = recs.map((rec, i) => {
      const im = mkImg("bgp", rec, i === 0 ? "full" : "thumb", i === 0)
      el.appendChild(im)
      return im
    })
    const seg = dur / Math.max(1, n)
    return {
      el,
      imgs: layers.filter((l) => l._req),
      update(lt) {
        layers.forEach((im, i) => {
          let a = i === 0 ? 1 : clamp((lt - (i * seg - 0.7)) / 1.4)
          if (i < n - 1) a = Math.min(a, 1 - clamp((lt - ((i + 1) * seg - 0.7)) / 1.4))
          im.style.opacity = a.toFixed(3)
          const k = clamp((lt - i * seg) / (seg + 1.4))
          im.style.transform = `scale(${(1.05 + 0.09 * k).toFixed(4)})`
        })
      }
    }
  }

  function mkOverlay(sc) {
    const el = div("show-scene show-overlay")
    const back = mkBackdrop(sc.bgs || [], sc.dur)
    el.appendChild(back.el)
    el.appendChild(div("veil"))
    const box = div("o-lines")
    el.appendChild(box)
    const upd = buildLines(sc.lines, box)
    return {
      el,
      imgs: back.imgs,
      vids: [],
      update(lt) {
        back.update(lt)
        upd(lt, sc.cps)
      }
    }
  }

  function capHtml(sc) {
    return `${sc.title ? `<h3>${esc(sc.title)}</h3>` : ""}${sc.quote ? `<p>${esc(sc.quote)}</p>` : ""}`
  }

  // 照片的"主画面"：单张照片 / 视频共用
  function mkSingle(sc, isVideo) {
    const el = div(`show-scene show-photo${sc.letter ? " is-letter" : ""}`)
    const still = isVideo ? (sc.video.thumb ? { src: sc.video.thumb, thumb: sc.video.thumb } : null) : sc.img
    const bg = still ? mkImg("bg", still, "thumb", false) : null
    const shade = div("shade")
    const box = div("box")
    let main = null
    let vid = null
    if (isVideo) {
      if (still) {
        main = mkImg("main poster", still, "full", false) // 视频出不来时，至少有一张封面
        box.appendChild(main)
      }
      vid = mkVid("main vid", sc.video)
      box.appendChild(vid)
    } else {
      main = mkImg("main", sc.img, "full", true)
      box.appendChild(main)
    }
    const cap = div(`cap${sc.letter ? " letter" : ""}`)
    cap.innerHTML = capHtml(sc)
    const kick = sc.kicker ? div("kick") : null
    if (kick) kick.textContent = sc.kicker
    if (bg) el.appendChild(bg)
    el.append(shade, box, cap)
    if (kick) el.appendChild(kick)
    return {
      el,
      imgs: isVideo ? [] : [main],
      vids: vid ? [vid] : [],
      idle() {
        if (vid && !vid.paused) vid.pause()
      },
      update(lt, env) {
        const k = clamp(lt / sc.dur)
        const dx = (sc.dir || 1) * (1.4 - 2.8 * k)
        // 视频不做推近和平移：画面一直在动，再叠一层缩放会更吃力、更容易卡
        if (!isVideo) box.style.transform = `translate3d(${dx}%,${-1.6 * k}%,0) scale(${1 + 0.085 * k})`
        if (bg && !isVideo) bg.style.transform = `scale(${1.04 + 0.05 * k})`
        if (sc.develop && main) {
          const d = easeOut(clamp(lt / 3.2))
          main.style.filter = `blur(${((1 - d) * 14).toFixed(2)}px) brightness(${(0.22 + 0.78 * d).toFixed(3)}) saturate(${(0.15 + 0.85 * d).toFixed(3)}) sepia(${((1 - d) * 0.7).toFixed(3)})`
        }
        const o = easeOut(clamp((lt - (sc.letter ? 0.8 : 1.1)) / 1.1))
        cap.style.opacity = o
        cap.style.transform = `translateY(${((1 - o) * 26).toFixed(2)}%)`
        if (kick) kick.style.opacity = (easeOut(clamp((lt - 0.4) / 0.9)) * (1 - clamp((lt - 3.4) / 0.9))).toFixed(3)
        if (vid && !vid._bad) syncVideo(vid, lt, env)
      }
    }
  }

  // 视频跟着时间走：网页里让它自己播，只在偏差太大时校正；导出时逐帧精确定位
  function syncVideo(v, lt, env) {
    const d = v.duration
    const hasLen = isFinite(d) && d > 0.5
    const target = hasLen ? lt % d : lt
    if (env && env.exact) {
      if (!v.paused) v.pause()
      if (Math.abs(v.currentTime - target) > 0.02) v.currentTime = target
    } else if (env && env.playing) {
      if (v.paused) {
        const p = v.play()
        if (p && p.catch) p.catch(() => {})
      }
      // 让视频自己顺着播；只有偏差真的很大才校正（频繁跳转正是卡顿的来源）。
      // 视频会循环，所以偏差要按"绕一圈"来算，免得在循环的接缝处误判。
      let diff = Math.abs(v.currentTime - target)
      if (hasLen) diff = Math.min(diff, d - diff)
      if (!v.seeking && diff > 1.2) v.currentTime = target
    } else if (!v.paused) {
      v.pause()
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
    const kick = sc.kicker ? div("kick") : null
    if (kick) {
      kick.textContent = sc.kicker
      el.appendChild(kick)
    }
    return {
      el,
      imgs,
      vids: [],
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
        if (kick) kick.style.opacity = (easeOut(clamp((lt - 0.4) / 0.9)) * (1 - clamp((lt - 3.4) / 0.9))).toFixed(3)
      }
    }
  }

  // 四宫格：四张照片依次"啪"地落下
  function mkGrid(sc) {
    const el = div("show-scene show-photo show-grid")
    const bg = mkImg("bg", sc.imgs[0], "thumb", false)
    const shade = div("shade")
    const box = div("gbox")
    const cells = sc.imgs.map((rec) => {
      const c = div("gcell")
      c.appendChild(mkImg("", rec, "full", true))
      box.appendChild(c)
      return c
    })
    el.append(bg, shade, box)
    const cap = div("cap")
    cap.innerHTML = capHtml(sc)
    el.appendChild(cap)
    const kick = sc.kicker ? div("kick") : null
    if (kick) {
      kick.textContent = sc.kicker
      el.appendChild(kick)
    }
    return {
      el,
      imgs: cells.map((c) => c.firstChild),
      vids: [],
      update(lt) {
        const k = clamp(lt / sc.dur)
        bg.style.transform = `scale(${1.04 + 0.05 * k})`
        box.style.transform = `scale(${(1 + 0.04 * k).toFixed(4)})`
        cells.forEach((c, i) => {
          const e = easeOut(clamp((lt - 0.28 * i - 0.1) / 0.7))
          c.style.opacity = e
          c.style.transform = `scale(${(1.14 - 0.14 * e).toFixed(3)})`
        })
        const o = easeOut(clamp((lt - 1.4) / 1.0))
        cap.style.opacity = o
        cap.style.transform = `translateY(${((1 - o) * 26).toFixed(2)}%)`
        if (kick) kick.style.opacity = (easeOut(clamp((lt - 0.4) / 0.9)) * (1 - clamp((lt - 3.4) / 0.9))).toFixed(3)
      }
    }
  }

  function mkDate(sc) {
    const el = div("show-scene show-date")
    const back = mkBackdrop(sc.bgs || [], sc.dur)
    el.appendChild(back.el)
    el.appendChild(div("veil"))
    const body = div("d-body")
    body.innerHTML = `
      <p class="d-kicker">${esc(sc.kicker)}</p>
      <h2 class="d-title">${esc(sc.title)}</h2>
      <i class="show-flourish"></i>
      <p class="d-head">${esc(sc.headWord)}</p>
      <p class="d-num"><b>0</b><span>${esc(sc.label)}</span></p>
      <p class="d-sub">${esc(sc.sub)}</p>`
    el.appendChild(body)
    const q = (s) => body.querySelector(s)
    const kicker = q(".d-kicker")
    const title = q(".d-title")
    const fl = q(".show-flourish")
    const headEl = q(".d-head")
    const num = q(".d-num")
    const numB = q(".d-num b")
    const sub = q(".d-sub")
    let lt0 = 0
    const fade = (node, at, span) => {
      const o = easeOut(clamp((lt0 - at) / (span || 0.9)))
      node.style.opacity = o
      node.style.transform = `translateY(${((1 - o) * 14).toFixed(2)}px)`
    }
    return {
      el,
      imgs: back.imgs,
      vids: [],
      update(lt) {
        lt0 = lt
        back.update(lt)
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
      vids: [],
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

  // 全集：所有照片铺满屏幕，数一数一共有多少个故事，所有故事的名字一个个浮出来，最后汇成一张合照
  function mkCatalog(sc) {
    const el = div("show-scene show-mosaic show-catalog")
    const grid = div("tiles")
    const tiles = sc.tiles.map((t) => {
      const cell = div("tile")
      cell.appendChild(mkImg("", t.img, "thumb", false))
      grid.appendChild(cell)
      return { cell, t }
    })
    const head = div("c-head")
    head.innerHTML = `
      <p class="c-kick">${esc(sc.kick || COPY.catalog.kick[0])}</p>
      <p class="c-num"><b>0</b><span>${esc(COPY.catalog.unit)}</span></p>
      <i class="show-flourish"></i>
      <p class="c-sub">${sc.sub.map(esc).join("<br>")}</p>`
    const cloud = div("c-cloud")
    const names = sc.titles.map((t) => {
      const s = document.createElement("span")
      s.textContent = t
      cloud.appendChild(s)
      return s
    })
    const cover = div("m-cover")
    const cim = mkImg("", sc.cover, "full", true)
    cover.appendChild(cim)
    const line = div("m-line")
    line.textContent = sc.line
    el.append(grid, head, cloud, cover, line)
    const kick = head.querySelector(".c-kick")
    const num = head.querySelector(".c-num")
    const numB = head.querySelector("b")
    const fl = head.querySelector(".show-flourish")
    const subEl = head.querySelector(".c-sub")
    const step = 0.15
    const T0 = 6.4 // 故事名字开始浮出来的时刻
    const OUT = T0 + names.length * step + 5.5 // 名字和数字淡出、转入合照的时刻
    return {
      el,
      imgs: [cim],
      vids: [],
      update(lt) {
        tiles.forEach((o) => {
          const e = easeOut(clamp((lt - 0.4 - o.t.delay * 0.7) / 0.7))
          o.cell.style.opacity = e
          o.cell.style.transform = `scale(${(0.7 + 0.3 * e).toFixed(3)})`
        })
        const dim = easeInOut(clamp((lt - 3.2) / 2.2))
        const out = easeInOut(clamp((lt - OUT) / 2.4))
        grid.style.transform = `scale(${(1 - 0.16 * out).toFixed(3)})`
        grid.style.filter = `brightness(${(1 - 0.7 * dim + 0.2 * out).toFixed(3)}) saturate(${(1 - 0.3 * dim).toFixed(3)})`
        const hv = easeOut(clamp((lt - 4.4) / 1.0)) * (1 - out)
        head.style.opacity = hv
        kick.style.opacity = 1
        const v = Math.round(sc.count * easeOut(clamp((lt - 4.8) / 2.8)))
        if (numB._v !== v) {
          numB._v = v
          numB.textContent = v
        }
        const f = easeOut(clamp((lt - 7.2) / 1.0))
        fl.style.opacity = f
        fl.style.transform = `scaleX(${f})`
        subEl.style.opacity = easeOut(clamp((lt - 8.2) / 1.2))
        cloud.style.opacity = 1 - out
        names.forEach((s, i) => {
          const e = easeOut(clamp((lt - T0 - i * step) / 0.55))
          s.style.opacity = e
          s.style.transform = `translateY(${((1 - e) * 40).toFixed(1)}%) scale(${(0.9 + 0.1 * e).toFixed(3)})`
        })
        const c = easeInOut(clamp((lt - OUT - 0.6) / 3.0))
        cover.style.opacity = c
        cover.style.transform = `scale(${(0.78 + 0.22 * c).toFixed(3)})`
        line.style.opacity = easeOut(clamp((lt - OUT - 3.8) / 1.4))
      }
    }
  }

  // 信笺：一张信纸慢慢浮上来，我写的话一个字一个字被"写"出来，最后落款、盖一枚小印章
  function mkPaper(sc) {
    const el = div("show-scene show-paper")
    const back = mkBackdrop(sc.bgs || [], sc.dur)
    el.appendChild(back.el)
    el.appendChild(div("veil"))
    const card = div("p-card")
    card.innerHTML = `
      <p class="p-date">${esc(sc.date)}</p>
      <p class="p-hello"></p>
      <div class="p-body"></div>
      <div class="p-foot"><span class="p-seal">${esc(sc.seal)}</span><span class="p-sign">${esc(sc.sign)}</span></div>`
    el.appendChild(card)
    const cps = sc.cps || 8
    const chars = []
    let at = 1.4
    const typeInto = (parent, text) => {
      Array.from(text).forEach((ch) => {
        const s = document.createElement("span")
        s.className = "c"
        s.textContent = ch
        parent.appendChild(s)
        chars.push({ s, t: at })
        at += 1 / cps
      })
    }
    typeInto(card.querySelector(".p-hello"), sc.hello)
    at += 0.5
    const body = card.querySelector(".p-body")
    sc.sents.forEach((sent) => {
      const p = document.createElement("p")
      body.appendChild(p)
      typeInto(p, sent)
      at += 0.45
    })
    const endAt = at
    const date = card.querySelector(".p-date")
    const sign = card.querySelector(".p-sign")
    const seal = card.querySelector(".p-seal")
    return {
      el,
      imgs: back.imgs,
      vids: [],
      update(lt) {
        back.update(lt)
        const e = easeOut(clamp(lt / 1.3))
        card.style.opacity = e
        card.style.transform = `translate(0,${(-50 + (1 - e) * 6).toFixed(2)}%) rotate(${(-1.1 + Math.sin(lt * 0.5) * 0.25).toFixed(3)}deg)`
        date.style.opacity = easeOut(clamp((lt - 0.7) / 0.8))
        chars.forEach((c) => {
          const o = clamp((lt - c.t) / 0.3)
          if (c.s._o !== o) {
            c.s._o = o
            c.s.style.opacity = o
          }
        })
        sign.style.opacity = easeOut(clamp((lt - endAt - 0.3) / 0.9))
        const k = easeOut(clamp((lt - endAt - 1.1) / 0.5))
        seal.style.opacity = k
        seal.style.transform = `rotate(-9deg) scale(${(1.5 - 0.5 * k).toFixed(3)})`
      }
    }
  }

  // 信的全集：写过的每一封信，一封一封落下来，摆满屏幕；顶上的数字随着信一起增加
  function mkWall(sc) {
    const el = div("show-scene show-wall")
    const back = mkBackdrop(sc.bgs || [], sc.dur)
    el.appendChild(back.el)
    el.appendChild(div("veil"))
    const head = div("c-head")
    head.innerHTML = `
      <p class="c-kick">${esc(sc.kick)}</p>
      <p class="c-num"><b>0</b><span>${esc(sc.unit)}</span></p>
      <i class="show-flourish"></i>
      <p class="c-sub">${esc(sc.sub)}</p>`
    el.appendChild(head)
    const holder = div("w-cards")
    el.appendChild(holder)
    const T0 = 2.6
    const cards = sc.cards.map((c, i) => {
      const d = div("w-card")
      d.style.left = `${c.x.toFixed(2)}%`
      d.style.top = `${c.y.toFixed(2)}%`
      d.style.height = `calc(var(--u) * ${sc.cardH.toFixed(2)})`
      d.innerHTML = `<b class="w-title">${esc(c.title)}</b><span class="w-text">${esc(c.text)}</span>`
      holder.appendChild(d)
      return { d, c, t0: T0 + i * sc.step }
    })
    const numB = head.querySelector("b")
    const fl = head.querySelector(".show-flourish")
    const sub = head.querySelector(".c-sub")
    return {
      el,
      imgs: back.imgs,
      vids: [],
      update(lt) {
        back.update(lt)
        head.style.opacity = easeOut(clamp((lt - 0.5) / 1.1))
        let landed = 0
        cards.forEach((o) => {
          const e = easeOut(clamp((lt - o.t0) / 0.6))
          if (lt >= o.t0 + 0.3) landed += 1
          o.d.style.opacity = e
          o.d.style.transform = `translate(-50%, -50%) translateY(${((1 - e) * -140).toFixed(1)}%) rotate(${(o.c.r + (1 - e) * -9).toFixed(2)}deg) scale(${(1.18 - 0.18 * e).toFixed(3)})`
        })
        const v = cards.length ? Math.min(sc.count, Math.round((sc.count * landed) / cards.length)) : 0
        if (numB._v !== v) {
          numB._v = v
          numB.textContent = v
        }
        const f = easeOut(clamp((lt - 1.4) / 1.0))
        fl.style.opacity = f
        fl.style.transform = `scaleX(${f})`
        sub.style.opacity = easeOut(clamp((lt - T0 + 0.6 + cards.length * sc.step * 0.6) / 1.2))
      }
    }
  }

  // 字句星河：每一段想你里最好的一句，像星星一样从下面慢慢升起；顶上数着我一共写了多少个字
  function mkSky(sc) {
    const el = div("show-scene show-sky")
    const back = mkBackdrop(sc.bgs || [], sc.dur)
    el.appendChild(back.el)
    el.appendChild(div("veil"))
    const head = div("c-head")
    head.innerHTML = `
      <p class="c-kick">${esc(sc.kick)}</p>
      <p class="c-num"><b>0</b><span>${esc(sc.unit)}</span></p>
      <i class="show-flourish"></i>
      <p class="c-sub">${esc(sc.sub)}</p>`
    el.appendChild(head)
    const holder = div("sk-lines")
    el.appendChild(holder)
    const T0 = 3.4
    const stars = sc.lines.map((text, i) => {
      const s = document.createElement("span")
      s.className = `sk${i % 3 === 0 ? " gold" : ""}`
      s.textContent = text
      holder.appendChild(s)
      return { s, x: 50 + (((i * 37) % 7) - 3) * 3.4, t0: T0 + i * sc.gap, ph: i * 1.7 }
    })
    const numB = head.querySelector("b")
    const fl = head.querySelector(".show-flourish")
    const sub = head.querySelector(".c-sub")
    return {
      el,
      imgs: back.imgs,
      vids: [],
      update(lt) {
        back.update(lt)
        head.style.opacity = easeOut(clamp((lt - 0.6) / 1.2))
        const v = Math.round(sc.total * easeOut(clamp((lt - 1.0) / 3.6)))
        if (numB._v !== v) {
          numB._v = v
          numB.textContent = withCommas(v)
        }
        const f = easeOut(clamp((lt - 3.0) / 1.0))
        fl.style.opacity = f
        fl.style.transform = `scaleX(${f})`
        sub.style.opacity = easeOut(clamp((lt - 4.0) / 1.2))
        stars.forEach((o) => {
          const k = (lt - o.t0) / sc.life
          if (k < 0 || k > 1) {
            if (o.s._o !== 0) {
              o.s._o = 0
              o.s.style.opacity = 0
            }
            return
          }
          const top = 105 - 112 * k // 从屏幕底下一路升到屏幕上沿之外，整屏都铺满
          // 走到顶部的标题数字那一带时几乎隐去，不压住数字和字幕
          const dim = 0.05 + 0.95 * clamp((top - 27) / 15)
          const a = easeOut(clamp(k / 0.07)) * (1 - easeOut(clamp((k - 0.93) / 0.07))) * dim
          o.s._o = a
          o.s.style.opacity = a.toFixed(3)
          const x = o.x + Math.sin(lt * 0.8 + o.ph) * 1.4
          o.s.style.transform = `translate3d(-50%,0,0)`
          o.s.style.left = `${x.toFixed(2)}%`
          o.s.style.top = `${top.toFixed(2)}%`
        })
      }
    }
  }

  function mkStats(sc) {
    const el = div("show-scene show-stats")
    const back = mkBackdrop(sc.bgs || [], sc.dur)
    el.appendChild(back.el)
    el.appendChild(div("veil"))
    const wrap = div("s-wrap")
    el.appendChild(wrap)
    const rows = sc.rows.map((r) => {
      const row = div("s-row")
      row.innerHTML = `<b>0</b><span>${esc(r.label)}</span>`
      wrap.appendChild(row)
      return { row, b: row.querySelector("b"), r }
    })
    return {
      el,
      imgs: back.imgs,
      vids: [],
      update(lt) {
        back.update(lt)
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

  const FACTORY = {
    overlay: mkOverlay,
    photo: (sc) => mkSingle(sc, false),
    video: (sc) => mkSingle(sc, true),
    pol: mkPol,
    grid: mkGrid,
    date: mkDate,
    mosaic: mkMosaic,
    catalog: mkCatalog,
    paper: mkPaper,
    wall: mkWall,
    sky: mkSky,
    stats: mkStats
  }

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
  const LOOK = 14 // 提前多少秒开始加载后面的照片和视频

  // 视频"吃饱了"没有：已经能顺畅播放，或者往后已缓冲出 2.5 秒（短视频则是缓冲到结尾）
  function videoFed(v, lt) {
    if (v._bad || v._giveUp || v.error) return true
    if (v.readyState >= 4) return true
    if (v.readyState < 3 && lt > 0.2) return false // 播到一半没数据了
    const t = v.currentTime
    for (let i = 0; i < v.buffered.length; i++) {
      if (v.buffered.start(i) <= t + 0.1 && v.buffered.end(i) >= t) {
        const ahead = v.buffered.end(i) - t
        const left = isFinite(v.duration) ? v.duration - t : 99
        return ahead >= Math.min(2.5, left - 0.05)
      }
    }
    return false
  }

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
      m.el.style.display = "none"
      layers.appendChild(m.el)
      mounted.set(sc.id, m)
      return m
    }
    function unmount(sc) {
      const m = mounted.get(sc.id)
      if (!m) return
      ;(m.vids || []).forEach((v) => {
        clearTimeout(v._timer)
        v.pause()
        v.removeAttribute("src")
        v.load()
      })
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

    // strict=true（导出视频）：连背景图也要等加载好，这样每一帧都完整
    function ready(t, ahead, strict) {
      let ok = true
      tl.scenes.forEach((sc) => {
        if (t + ahead < sc.start || t > sc.start + sc.dur) return
        const m = mounted.get(sc.id)
        if (!m) {
          ok = false
          return
        }
        const imgs = strict ? Array.from(m.el.querySelectorAll("img")) : m.imgs
        if (imgs.some((im) => (strict || im._req) && !im._ok)) ok = false
        // 视频：要先缓冲出几秒再开始，播的过程中如果又"饿"了，就让整部片子先等一等，等它缓冲好再继续——
        // 这样视频不会一卡一卡的，也不会和画面、音乐错开。
        if ((m.vids || []).some((v) => !v._ok || (!strict && !videoFed(v, t - sc.start)))) ok = false
      })
      return ok
    }

    function render(t, env) {
      mountWindow(t, LOOK)
      tl.scenes.forEach((sc) => {
        const m = mounted.get(sc.id)
        if (!m) return
        const lt = t - sc.start
        if (lt < -0.001 || lt > sc.dur + 0.001) {
          if (m.el.style.display !== "none") m.el.style.display = "none"
          if (m.idle) m.idle()
          return
        }
        if (m.el.style.display === "none") m.el.style.display = ""
        const a = Math.min(sc.fi > 0 ? clamp(lt / sc.fi) : 1, sc.fo > 0 ? clamp((sc.dur - lt) / sc.fo) : 1)
        m.el.style.opacity = easeInOut(a)
        m.update(lt, env || {})
      })
      drawPetals(ctx2d, petals, t, W, H, petalLevel(tl.petalKeys, t))
    }

    // 导出时：等画面里的视频真的跳到了指定的那一帧
    async function settle(t) {
      const waits = []
      tl.scenes.forEach((sc) => {
        if (t < sc.start || t > sc.start + sc.dur) return
        const m = mounted.get(sc.id)
        ;(m && m.vids ? m.vids : []).forEach((v) => {
          if (v._bad) return
          if (v.seeking || v.readyState < 2) {
            waits.push(new Promise((res) => {
              const done = () => {
                v.removeEventListener("seeked", done)
                v.removeEventListener("loadeddata", done)
                res()
              }
              v.addEventListener("seeked", done)
              v.addEventListener("loadeddata", done)
              setTimeout(done, 6000)
            }))
          }
        })
      })
      if (waits.length) await Promise.all(waits)
    }

    function destroy() {
      tl.scenes.forEach(unmount)
      mounted.clear()
      stage.remove()
    }

    return { stage, layout, render, ready, mountWindow, settle, destroy, size: () => ({ W, H }) }
  }

  // ───────────────────────── 网页播放器 ─────────────────────────
  // 能不能在网页里录屏保存：要电脑上的 Chrome / Edge（手机浏览器不行）
  const RECORD_TYPES = ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4;codecs=avc1,mp4a", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
  function canRecord() {
    const md = typeof navigator !== "undefined" && navigator.mediaDevices
    return !!(md && md.getDisplayMedia && typeof MediaRecorder !== "undefined" && !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || ""))
  }

  function play(options) {
    const snap = options.snapshot
    // 提前导出好的视频版本 [{seed, fp, url, mb, name}]：放映时只从"内容对得上"的版本里抽，
    // 这样看完这一遍，就能下载到和它一模一样的 MP4。内容变了（指纹对不上）就不再用它们。
    const pool = (Array.isArray(options.pool) ? options.pool : []).filter((v) => v && v.seed && v.url && v.fp)
    const poolOk = new Map()
    function poolPick(excludeSeed) {
      const ok = []
      pool.forEach((v) => {
        if (!poolOk.has(v.seed)) {
          let good = false
          try { good = build(snap, Object.assign({}, options.cfg, { seed: v.seed })).fp === v.fp } catch (e) {}
          poolOk.set(v.seed, good)
        }
        if (poolOk.get(v.seed)) ok.push(v)
      })
      const more = ok.filter((v) => v.seed !== excludeSeed)
      const list = more.length ? more : ok
      return list.length ? list[Math.floor(Math.random() * list.length)] : null
    }
    let version = null
    let tl
    if (options.seed) {
      tl = build(snap, Object.assign({}, options.cfg, { seed: options.seed }))
      version = pool.find((v) => v.seed === tl.seed && v.fp === tl.fp) || null
    } else {
      version = pool.length ? poolPick(0) : null
      tl = build(snap, Object.assign({}, options.cfg, { seed: version ? version.seed : 0 }))
    }
    const host = div("show-root")
    document.body.appendChild(host)
    document.body.classList.add("is-showing")
    let engine = createEngine(host, tl)
    const audio = options.audio || null
    const prior = audio ? { vol: audio.volume, muted: audio.muted, paused: audio.paused } : null
    try {
      console.log(`[放映] 这次的组合编号：${tl.seed}（网址后加 ?seed=${tl.seed} 可以再看到同一种）`)
    } catch (e) {}

    const ui = div("show-ui")
    ui.innerHTML = `
      <div class="ui-top">
        <span class="ui-chap" id="show-chap"></span>
        <span class="ui-btns">
          <button type="button" class="ui-btn" data-show="exit">自己翻 ›</button>
        </span>
      </div>
      <div class="ui-bottom">
        <span class="ui-btns">
          <button type="button" class="ui-btn" data-show="prev" aria-label="上一段">‹ 上一段</button>
          <button type="button" class="ui-btn" data-show="pause" id="show-pause" aria-label="暂停">暂停</button>
          <button type="button" class="ui-btn" data-show="next" aria-label="下一段">下一段 ›</button>
          <button type="button" class="ui-btn" data-show="mute" aria-label="静音">♪</button>
        </span>
      </div>
      <div class="ui-center" id="show-center"></div>
      <div class="ui-wait" id="show-wait">正在把照片一张张摆好…</div>
      <div class="ui-bar"><i id="show-bar"></i></div>
      <div class="ui-end hidden" id="show-end">
        <button type="button" class="ui-pill" data-show="browse">现在，自己慢慢翻</button>
        <button type="button" class="ui-pill ghost" data-show="again">换一种组合，再看一遍</button>
        <button type="button" class="ui-pill ghost" data-show="record" id="show-rec-btn">保存成视频</button>
        <a class="ui-pill ghost hidden" id="show-dl" download>下载这一遍</a>
      </div>
      <div class="ui-toast" id="show-toast"></div>`
    engine.stage.appendChild(ui)
    const $ = (id) => ui.querySelector(id)
    const chapEl = $("#show-chap")
    const barEl = $("#show-bar")
    const waitEl = $("#show-wait")
    const centerEl = $("#show-center")
    const endEl = $("#show-end")
    const toastEl = $("#show-toast")
    if (!canRecord()) $("#show-rec-btn").remove()
    const dlEl = $("#show-dl")
    function setVersion(v) {
      version = v || null
      if (version) {
        dlEl.href = version.url
        dlEl.setAttribute("download", version.name || "放映.mp4")
        dlEl.textContent = `下载这一遍${version.mb ? `（约 ${version.mb} MB）` : ""}`
      }
      dlEl.classList.toggle("hidden", !version)
      if (options.onVersion) options.onVersion(version)
    }
    dlEl.addEventListener("click", (e) => {
      if (options.onEvent) options.onEvent("download", {})
      // 微信里不能直接下载文件
      if (/MicroMessenger/i.test(navigator.userAgent || "")) {
        e.preventDefault()
        toast("微信里不能直接下载，请点右上角“···”，选“在浏览器打开”")
      }
    })
    setVersion(version)

    let T = tl.duration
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
      engine.render(t, { playing: !paused && !buffering && t < T })
      audioSync(false)
      barEl.style.width = `${(t / T) * 100}%`
      waitEl.classList.toggle("on", buffering && !paused)
      const name = chapterAt(t)
      if (name !== lastChap) {
        lastChap = name
        chapEl.textContent = "" // 不再在画面上显示章节名，章节只用来定位"上一段/下一段"
      }
      if (t >= T && !ended) {
        ended = true
        showCtrl(false)
        if (recording) {
          setTimeout(finishRecord, 1800) // 多录一小会儿，让结尾淡出完整
          const r = recording
          setTimeout(() => {
            if (!r.discard) endEl.classList.remove("hidden")
          }, 2600)
        } else endEl.classList.remove("hidden")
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

    // ── 保存成视频：在电脑的 Chrome / Edge 里，把"这一页"录下来（实时录，约 5 分钟），结束后自动存成文件 ──
    let recording = null
    let toastTimer = 0
    function toast(text) {
      toastEl.textContent = text
      toastEl.classList.add("on")
      clearTimeout(toastTimer)
      toastTimer = setTimeout(() => toastEl.classList.remove("on"), 4200)
    }
    async function startRecord() {
      if (recording || !alive) return
      if (!canRecord()) {
        toast("这个浏览器录不了，请用电脑上的 Chrome 或 Edge")
        return
      }
      let stream
      try {
        // 浏览器会弹出一个选择框：请选"此标签页"，并保持"同时分享标签页音频"勾选
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: 30 },
          audio: true,
          preferCurrentTab: true,
          selfBrowserSurface: "include",
          surfaceSwitching: "exclude",
          systemAudio: "exclude"
        })
      } catch (e) {
        toast("已取消，没有开始录制")
        return
      }
      const vt = stream.getVideoTracks()[0]
      const stop = () => stream.getTracks().forEach((x) => x.stop())
      let surface = ""
      try {
        surface = (vt.getSettings() || {}).displaySurface || ""
      } catch (e) {}
      if (surface && surface !== "browser" && !window.__recAnySurface) { // __recAnySurface 仅供自动化测试用
        stop()
        toast("请在弹框里选“此标签页”，不要选整个屏幕或窗口")
        return
      }
      // 只录放映画面（裁掉浏览器页面其它部分）
      try {
        if (window.RestrictionTarget && vt.restrictTo) await vt.restrictTo(await window.RestrictionTarget.fromElement(engine.stage))
        else if (window.CropTarget && vt.cropTo) await vt.cropTo(await window.CropTarget.fromElement(engine.stage))
      } catch (e) {}
      const mime = RECORD_TYPES.find((m) => MediaRecorder.isTypeSupported(m)) || ""
      let rec
      try {
        rec = new MediaRecorder(stream, Object.assign({ videoBitsPerSecond: 8000000, audioBitsPerSecond: 192000 }, mime ? { mimeType: mime } : {}))
      } catch (e) {
        stop()
        toast("这个浏览器录不了，请用电脑上的 Chrome 或 Edge")
        return
      }
      const chunks = []
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size) chunks.push(e.data)
      }
      const mp4 = /mp4/.test(rec.mimeType || mime)
      recording = { rec, stream, chunks, mp4, stop, discard: false, hasAudio: stream.getAudioTracks().length > 0 }
      vt.addEventListener("ended", () => {
        if (recording && recording.rec === rec) cancelRecord("录制被中断了，已取消")
      })
      rec.onstop = () => {
        const r = recording
        recording = null
        stop()
        ui.classList.remove("rec")
        host.classList.remove("is-recording")
        if (!r || r.discard || !chunks.length) return
        const blob = new Blob(chunks, { type: r.mp4 ? "video/mp4" : "video/webm" })
        const a = document.createElement("a")
        a.href = URL.createObjectURL(blob)
        a.download = `给紫钦-放映.${r.mp4 ? "mp4" : "webm"}`
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(a.href), 60000)
        toast(r.mp4 ? "已保存到下载文件夹：给紫钦-放映.mp4" : "已保存为 webm 格式（这个浏览器还不能直接存 mp4）")
      }
      // 从头开始：先把前面几幕加载好，再同时开录、开播
      ui.classList.add("rec")
      host.classList.add("is-recording")
      muted = false
      ui.querySelector(`[data-show="mute"]`).classList.remove("off")
      paused = true
      seek(0)
      const t0 = Date.now()
      while (alive && recording && !engine.ready(0, 0.35) && Date.now() - t0 < 25000) {
        engine.mountWindow(0, LOOK)
        await new Promise((r) => setTimeout(r, 120))
      }
      if (!alive || !recording) return
      rec.start(1000)
      await new Promise((r) => setTimeout(r, 400))
      paused = false
      buffering = true
      audioSync(true)
    }
    function finishRecord() {
      if (recording && recording.rec.state !== "inactive") recording.rec.stop()
    }
    function cancelRecord(msg) {
      if (!recording) return
      recording.discard = true
      if (recording.rec.state !== "inactive") recording.rec.stop()
      else recording.stop()
      recording = null
      ui.classList.remove("rec")
      host.classList.remove("is-recording")
      if (msg) toast(msg)
    }

    // 换一种组合：重新抽一遍内容，从头放
    function reshuffle() {
      const next = pool.length ? poolPick(tl.seed) : null
      const fresh = next ? next.seed : Math.floor(Math.random() * 4294967295) || 1
      engine.destroy()
      tl = build(snap, Object.assign({}, options.cfg, { seed: fresh }))
      setVersion(next)
      engine = createEngine(host, tl)
      engine.stage.appendChild(ui)
      T = tl.duration
      try {
        console.log(`[放映] 这次的组合编号：${tl.seed}`)
      } catch (e) {}
      paused = false
      host.classList.remove("is-paused")
      centerEl.textContent = ""
      lastChap = ""
      buffering = true
      seek(0)
    }

    // 控件平时藏着，点一下画面才浮出来，几秒后自己退下（暂停时一直留着）
    let ctrlTimer = 0
    function showCtrl(on) {
      clearTimeout(ctrlTimer)
      ui.classList.toggle("ctrl-on", on)
      if (on && !paused && !ended) ctrlTimer = setTimeout(() => ui.classList.remove("ctrl-on"), 3800)
    }
    function bumpCtrl() {
      if (ui.classList.contains("ctrl-on")) showCtrl(true)
    }

    function togglePause() {
      if (ended) return
      paused = !paused
      host.classList.toggle("is-paused", paused)
      centerEl.textContent = paused ? "❚❚" : ""
      const pb = ui.querySelector("#show-pause")
      if (pb) pb.textContent = paused ? "继续" : "暂停"
      audioSync(false)
      if (ui.classList.contains("ctrl-on")) showCtrl(true)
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
      cancelRecord()
      clearTimeout(ctrlTimer)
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
      if (options.onEvent) options.onEvent("exit", { why, ended, pct: Math.round(Math.min(1, t / Math.max(1, T)) * 100) })
      if (options.onExit) options.onExit(why)
    }

    function onResize() {
      engine.layout()
    }
    function onKey(e) {
      if (e.key === " " || e.key === "Spacebar") {
        e.preventDefault()
        togglePause()
      } else if (e.key === "Escape") {
        if (recording) cancelRecord("已取消录制")
        else close("exit")
      }
      else if (e.key === "ArrowRight") jump(1)
      else if (e.key === "ArrowLeft") jump(-1)
    }
    function onVis() {
      if (document.hidden && !paused && !ended && !recording) togglePause()
    }

    host.addEventListener("click", (e) => {
      const b = e.target.closest("[data-show]")
      if (!b) {
        if (!ended) showCtrl(!ui.classList.contains("ctrl-on"))
        return
      }
      e.stopPropagation()
      const act = b.dataset.show
      if (act === "exit") close("exit")
      else if (act === "pause") togglePause()
      else if (act === "prev") { jump(-1); bumpCtrl() }
      else if (act === "next") { jump(1); bumpCtrl() }
      else if (act === "browse") close("browse")
      else if (act === "again") reshuffle()
      else if (act === "record") startRecord()
      else if (act === "mute") {
        muted = !muted
        b.classList.toggle("off", muted)
        bumpCtrl()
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
    if (options.onEvent) options.onEvent("start", { seed: tl.seed })
    if (options.record) startRecord() // 从首页点“保存成视频”进来：在点击手势里直接弹出录制选择框
    return { close, seek, duration: T, get timeline() { return tl } }
  }

  // ───────────────────────── 导出：逐帧取画面 ─────────────────────────
  // 给 _tools/export-show.js 用：页面里不跑时钟，由外面一帧一帧喊 seek(t)。
  function exportMode(options) {
    const tl = build(options.snapshot, Object.assign({}, options.cfg, { seed: options.seed || 0 }))
    const host = div("show-root is-export")
    document.body.appendChild(host)
    document.body.classList.add("is-showing", "show-export")
    const engine = createEngine(host, tl, { fill: true, dpr: options.dpr || 2 })
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    async function seek(t) {
      const env = { exact: true }
      engine.mountWindow(t, LOOK)
      engine.render(t, env)
      const t0 = Date.now()
      while (!engine.ready(t, 0.01, true) && Date.now() - t0 < 40000) {
        await sleep(40)
        engine.mountWindow(t, LOOK)
        engine.render(t, env)
      }
      engine.render(t, env)
      await engine.settle(t)
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      return true
    }
    // 时间线里用到的视频地址（导出前先转码成通用格式，再用 mapVideos 换成本地副本）
    function videos() {
      const out = []
      tl.scenes.forEach((s) => {
        if (s.kind === "video" && !out.includes(s.video.src)) out.push(s.video.src)
      })
      return out
    }
    function mapVideos(map) {
      tl.scenes.forEach((s) => {
        if (s.kind === "video" && map[s.video.src]) s.video = Object.assign({}, s.video, { src: map[s.video.src] })
      })
      return true
    }
    return { duration: tl.duration, seed: tl.seed, fp: tl.fp, timeline: tl, seek, size: engine.size, videos, mapVideos }
  }

  const api = { CFG, COPY, build, play, exportMode, canRecord, pickLine, pickQuote, imagesOf, fingerprint }
  root.Show = api
  if (typeof module !== "undefined" && module.exports) module.exports = api
})(typeof window !== "undefined" ? window : globalThis)

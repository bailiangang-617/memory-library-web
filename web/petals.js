// 氛围层：淡紫花瓣与金色微光缓缓飘落。
// 只负责画面，不拦截点击；用户开了"减少动态效果"时不启动；页面在后台时暂停。
;(function () {
  let canvas = null
  let ctx = null
  let items = []
  let raf = 0
  let last = 0
  let w = 0
  let h = 0
  let dpr = 1

  const PETAL_COLORS = [
    [226, 205, 238],
    [214, 188, 230],
    [240, 214, 232],
    [232, 200, 220]
  ]
  const GOLD = [214, 184, 132]

  function quiet() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  }

  function rand(a, b) {
    return a + Math.random() * (b - a)
  }

  function spawn(anywhere) {
    const dust = Math.random() < 0.28
    const size = dust ? rand(1.2, 2.4) : rand(7, 14)
    return {
      dust,
      x: rand(-0.05, 1.05) * w,
      y: anywhere ? rand(-0.1, 1) * h : rand(-60, -10),
      size,
      vy: dust ? rand(8, 16) : rand(16, 34),
      sway: rand(14, 38),
      swaySpeed: rand(0.35, 0.8),
      phase: rand(0, Math.PI * 2),
      rot: rand(0, Math.PI * 2),
      spin: rand(-0.7, 0.7),
      flip: rand(0, Math.PI * 2),
      flipSpeed: rand(0.8, 1.8),
      alpha: dust ? rand(0.35, 0.7) : rand(0.28, 0.55),
      color: dust ? GOLD : PETAL_COLORS[(Math.random() * PETAL_COLORS.length) | 0],
      t: 0
    }
  }

  function resize() {
    if (!canvas) return
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    w = window.innerWidth
    h = window.innerHeight
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    canvas.style.width = w + "px"
    canvas.style.height = h + "px"
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  function drawPetal(p) {
    const s = p.size
    const squash = Math.max(0.25, Math.abs(Math.cos(p.flip)))
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.rotate(p.rot)
    ctx.scale(1, squash)
    ctx.beginPath()
    ctx.moveTo(0, -s)
    ctx.bezierCurveTo(s * 0.9, -s * 0.7, s * 0.8, s * 0.6, 0, s)
    ctx.bezierCurveTo(-s * 0.8, s * 0.6, -s * 0.9, -s * 0.7, 0, -s)
    ctx.closePath()
    const c = p.color
    const g = ctx.createLinearGradient(0, -s, 0, s)
    g.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${p.alpha})`)
    g.addColorStop(1, `rgba(${c[0] - 20},${c[1] - 24},${c[2] - 10},${p.alpha * 0.8})`)
    ctx.fillStyle = g
    ctx.fill()
    ctx.restore()
  }

  function drawDust(p) {
    const c = p.color
    const twinkle = 0.55 + 0.45 * Math.sin(p.t * 2.2 + p.phase)
    ctx.beginPath()
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
    ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${p.alpha * twinkle})`
    ctx.shadowColor = `rgba(${c[0]},${c[1]},${c[2]},0.8)`
    ctx.shadowBlur = 6
    ctx.fill()
    ctx.shadowBlur = 0
  }

  function frame(now) {
    raf = requestAnimationFrame(frame)
    const dt = Math.min((now - last) / 1000 || 0.016, 0.05)
    last = now
    ctx.clearRect(0, 0, w, h)
    for (let i = 0; i < items.length; i++) {
      const p = items[i]
      p.t += dt
      p.y += p.vy * dt
      p.x += Math.sin(p.t * p.swaySpeed + p.phase) * p.sway * dt
      p.rot += p.spin * dt
      p.flip += p.flipSpeed * dt
      if (p.y > h + 24 || p.x < -60 || p.x > w + 60) {
        items[i] = spawn(false)
        continue
      }
      if (p.dust) drawDust(p)
      else drawPetal(p)
    }
  }

  function onVisibility() {
    if (!canvas) return
    if (document.hidden) {
      cancelAnimationFrame(raf)
      raf = 0
    } else if (!raf) {
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }
  }

  function start() {
    if (canvas || quiet()) return
    canvas = document.createElement("canvas")
    canvas.id = "petals"
    canvas.setAttribute("aria-hidden", "true")
    canvas.style.cssText = "position:fixed;left:0;top:0;pointer-events:none;z-index:2;opacity:0;transition:opacity 2.4s ease"
    document.body.appendChild(canvas)
    ctx = canvas.getContext("2d")
    resize()
    const count = w < 640 ? 14 : 24
    items = Array.from({ length: count }, () => spawn(true))
    window.addEventListener("resize", resize)
    document.addEventListener("visibilitychange", onVisibility)
    last = performance.now()
    raf = requestAnimationFrame(frame)
    requestAnimationFrame(() => requestAnimationFrame(() => { canvas.style.opacity = "1" }))
  }

  function stop() {
    if (!canvas) return
    cancelAnimationFrame(raf)
    raf = 0
    window.removeEventListener("resize", resize)
    document.removeEventListener("visibilitychange", onVisibility)
    canvas.remove()
    canvas = null
    ctx = null
    items = []
  }

  window.startPetals = start
  window.stopPetals = stop
})()

// 提前导出几个"放映版本"（MP4），放到 _export/pool/。网页放映时只从这几个版本里抽，
// 所以每一遍看完都能下载到和它一模一样的视频。
//
// 用法（项目根目录）：
//   node _tools/render-show-pool.js                 导出还没做的版本（已经做好的会跳过，可以中途停了再接着做）
//   node _tools/render-show-pool.js --scale 2       清晰度更高（1080x1920），更慢更大
// 做完后运行：node _tools/publish-show-video.js   上传并让网页用上这些版本
// 要换成别的组合：改下面的 SEEDS；内容有增删之后，需要把 _export/pool 里的文件删掉重新做。
const { spawnSync } = require("child_process")
const fs = require("fs")
const path = require("path")

const root = path.resolve(__dirname, "..")
const SEEDS = [20261209, 31415, 27182, 16180, 14142]
const args = process.argv.slice(2)
const at = (name, def) => {
  const i = args.indexOf(`--${name}`)
  return i < 0 ? def : args[i + 1]
}
const scale = at("scale", "1.5") // 1.5 = 810x1440；2 = 1080x1920
const crf = at("crf", "23")
const dir = path.join(root, "_export", "pool")
fs.mkdirSync(dir, { recursive: true })

for (const seed of SEEDS) {
  const out = path.join(dir, `v-${seed}.mp4`)
  if (fs.existsSync(out) && fs.existsSync(out + ".json")) {
    console.log(`已有：${path.basename(out)}，跳过`)
    continue
  }
  console.log(`\n=== 开始导出组合 ${seed}（${new Date().toLocaleTimeString()}）===`)
  const r = spawnSync(process.execPath, [path.join(__dirname, "export-show.js"), "--seed", String(seed), "--scale", scale, "--crf", crf, "--out", out], { stdio: "inherit", cwd: root })
  if (r.status !== 0) {
    console.log(`组合 ${seed} 导出失败（退出码 ${r.status}），继续下一个`)
    try { fs.unlinkSync(out) } catch (e) {}
  }
}
console.log("\n全部处理完。下一步：node _tools/publish-show-video.js")

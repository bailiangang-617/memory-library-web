@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在把"放映"导出成 MP4（竖屏 1080x1920，带音乐），大约需要 30~40 分钟，请不要关闭这个窗口。
echo 每次导出的组合是随机的；想固定某一种，运行：导出放映视频.bat 组合编号
echo.
if "%~1"=="" (
  node _tools\export-show.js
) else (
  node _tools\export-show.js --seed %~1
)
echo.
echo 导出的文件在：%~dp0_export\给紫钦-放映.mp4
pause

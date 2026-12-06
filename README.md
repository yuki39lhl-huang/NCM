# maid in 彦斋

在自己的电脑上转换网易云音乐 NCM 和酷狗音乐 KGG v5 文件。默认输出 MP3，原音频已是 MP3 时直接保存。也可以选择「保留原格式」以保留原始音频编码。

KGG 会自动从本地酷狗数据库的下载记录和共享文件记录查找歌曲的 eKey。

本工具与网易云音乐、酷狗音乐无关。请只转换你有权使用的文件。

## 下载便携版

现有 v1.0.0 便携版支持 NCM。KGG 和 MP3 转码功能可通过下方步骤运行或打包 v1.1.0 源码。便携版无需另外安装 Node.js 或 Electron。

[下载 Windows 便携版](https://github.com/yuki39lhl-huang/NCM-/releases/download/v1.0.0/maid-in-portable.zip)

也可以从 [Releases](https://github.com/yuki39lhl-huang/NCM-/releases/latest) 页面下载 `maid-in-portable.zip`。解压后的程序是 `maid in 彦斋.exe`，双击即可使用。GitHub 不能保留带空格和中文的下载文件名，所以发布页上的压缩包用了英文名。

第一次打开时，Windows 可能提示未知发布者，选择仍要运行。

使用步骤：

1. 在「解析格式」中选择 NCM 或 KGG，再添加文件、文件夹或拖入窗口。
2. 选择输出目录。默认输出 MP3，需要保留原始编码时请选择「保留原格式」。
3. 点击「开始转换」，阅读提示后选择「继续转换」。

程序会查找 KGG 文件所在目录、上一级目录和常见酷狗数据目录中的 `KGMusicV3.db`。数据库在其他位置时，可手动选择数据库，也可以选用 UTF-8 JSON 密钥表。JSON 格式如下，示例值需要换成真实密钥 ID 和 eKey。

```json
{"0123456789abcdef0123456789abcdef": "对应歌曲的 eKey"}
```

KGG v5 文件提供密钥 ID，需使用含有歌曲对应 eKey 的数据库。若查找失败，转换列表会显示该 ID。

## 拉取源码后运行

需要已安装 Node.js 20 或更高版本。

```bash
cd desktop
npm install
npm run dev
```

`npm run dev` 会打开 Electron 桌面窗口。FFmpeg 随项目依赖安装，用于将非 MP3 音频转为 MP3。

## 自己打包便携版

在 `desktop` 目录执行：

```bash
npm install
npm run build:win
```

国内网络如果下载 Electron 运行时失败，可以先设置镜像再打包：

```powershell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
npm run build:win
```

打包结果在 `desktop/dist/maid in 彦斋.exe`。

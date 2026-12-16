# 即读 ReadHop

[English](README.md) · 简体中文 · [日本語](README.ja.md)

[![下载 Mac 版](assets/download-zh.svg)](https://github.com/Tsubasa0907/ReadHop/releases/download/v0.2.0/ReadHop-0.2.0-mac-arm64.zip)

**适用于 Apple 芯片 Mac（arm64）** · [版本 0.2.0](https://github.com/Tsubasa0907/ReadHop/releases/tag/v0.2.0)。解压后，把 **即读.app** 拖进「应用程序」并打开，无需编译。

打开即读，用数据线连接 Kindle，把**一本电子书**拖进窗口，或点「或选择一本书」。
即读会自动找到 `documents` 文件夹，写入后校验 SHA-256。点「安全弹出」，看到成功提示后再拔线。

- 全程在 Mac 和 Kindle 之间传输，不上传书籍。无需登录、付费或联网，没有次数限制。
- PDF、MOBI 和 AZW3 直接导入。导入无 DRM 的 EPUB 前，请先把
  [calibre](https://calibre-ebook.com/download_osx) 安装到「应用程序」。即读会在本机转为 AZW3，不移除 DRM。
- Kindle 需要在访达中显示为磁盘。暂不支持仅通过 MTP 连接的设备。请一次只连一台。
- 同名同内容会跳过，同名不同内容会编号保留。窗口底部可切换简体中文、日语和英语。

## 从源码运行

Mac 需要 Node.js 24、npm、Xcode 及命令行工具。源码压缩包不是安装包。

```sh
npm ci
npm test
npm run build:native-helpers:release
npm run dev
```

Apple 芯片 Mac 可用 `npm run package:dev:arm64` 生成本机测试包。测试包仅供本机验证，不用于分发。

## 使用与修改

**源码公开，保留权利，并非开源许可。** 可以查看、在 GitHub 上 Fork，以及在个人设备上构建和运行原版。
如想修改，包括修改自己的副本，请先在原仓库提交 Issue 说明方案，**获得权利人的书面许可后再动手**。
未经许可不得再分发。具体条件及例外见 [LICENSE](LICENSE)。请勿在 Issue 中附上个人书籍、凭据或隐私信息。

本项目独立开发，与 Amazon 无隶属关系。Kindle 是 Amazon 的商标。

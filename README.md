# ReadHop

English · [简体中文](README.zh-CN.md) · [日本語](README.ja.md)

[![Download for Mac](assets/download-en.svg)](https://github.com/Tsubasa0907/ReadHop/releases/download/v0.2.0/ReadHop-0.2.0-mac-arm64.zip)

**Apple silicon (arm64)** · [Version 0.2.0](https://github.com/Tsubasa0907/ReadHop/releases/tag/v0.2.0). Unzip the download, move **即读.app** to **Applications**, and open it. No build tools needed.

Drop a book on your Mac. Read it on your Kindle.

ReadHop is a macOS menu bar app for USB transfers. Open the app, connect
your Kindle with a data cable, then drop **one ebook** into the window or
click **or choose a book**. ReadHop finds the `documents` folder and verifies
the copy with SHA-256. Click **Eject safely** before unplugging.

- Works offline. No account, trial counter, payment, or book upload.
- PDF, MOBI and AZW3 are copied directly. For DRM-free EPUB, install
  [calibre](https://calibre-ebook.com/download_osx) in Applications first.
  Conversion to AZW3 happens locally. ReadHop does not remove DRM.
- Requires a Kindle that appears as a mounted drive in Finder. MTP-only
  connections are not supported. Connect one Kindle at a time.
- Same filename and contents: skip. Same filename but different contents:
  keep both. Choose English, 简体中文 or 日本語 in the footer.

## Run from source

On a Mac with Node.js 24, npm, Xcode and its command line tools:

```sh
npm ci
npm test
npm run build:native-helpers:release
npm run dev
```

For an Apple silicon local test build, use `npm run package:dev:arm64`.
Development builds are ad hoc signed and not for distribution. Source
archives are not installers. See [the build scripts](scripts/) for the
separate Developer ID signing, notarization and verification steps.

## Permissions

**Source available, not open source.** You may view, fork on GitHub and
build the unmodified app for personal use. Please open an issue describing
your proposal and **obtain the owner's written permission before making
changes**, including to a fork. See [LICENSE](LICENSE) for the terms and
exceptions. Do not attach private books, credentials or personal data to issues.

ReadHop is independent of Amazon. Kindle is an Amazon trademark.

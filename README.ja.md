# ReadHop

[English](README.md) · [简体中文](README.zh-CN.md) · 日本語

[![Mac 版をダウンロード](assets/download-ja.svg)](https://github.com/Tsubasa0907/ReadHop/releases/download/v0.2.0/ReadHop-0.2.0-mac-arm64.zip)

**Apple シリコン搭載 Mac（arm64）向け** · [バージョン 0.2.0](https://github.com/Tsubasa0907/ReadHop/releases/tag/v0.2.0)。ZIP を展開し、**即读.app** を「アプリケーション」に移動して開きます。ビルドは不要です。

Mac で ReadHop を開き、データ通信対応の USB ケーブルで Kindle を接続します。
電子書籍を **1 冊ずつ** ウィンドウにドロップするか、「または本を選択」をクリックしてください。
`documents` フォルダを自動で見つけ、転送後に SHA-256 でファイルを照合します。
「安全に取り外す」を押し、完了を確認してからケーブルを抜いてください。

- ログインや支払いは不要です。回数制限はなく、オフラインで利用できます。書籍をアップロードしません。
- PDF、MOBI、AZW3 はそのまま転送します。DRM のない EPUB を転送する場合は、事前に
  [calibre](https://calibre-ebook.com/download_osx) を「アプリケーション」にインストールしてください。
  Mac 上で AZW3 に変換します。DRM の解除には対応していません。
- Finder にドライブとして表示される Kindle が対象です。MTP 専用の機種には対応していません。
  一度に接続するのは 1 台にしてください。
- 同名で内容が同じ場合はスキップし、異なる場合は連番を付けて両方残します。
  画面下部で日本語、英語、簡体字中国語に切り替えられます。

## ソースから起動する

Mac に Node.js 24、npm、Xcode とコマンドラインツールが必要です。ソースの ZIP はインストーラではありません。

```sh
npm ci
npm test
npm run build:native-helpers:release
npm run dev
```

Apple シリコン搭載 Mac では `npm run package:dev:arm64` でローカル検証用のビルドを作成できます。配布用ではありません。

## 利用と変更

**ソースは公開していますが、オープンソースライセンスではありません。**
閲覧、GitHub 上のフォーク、個人利用のための未変更版のビルドと実行が可能です。
フォークを含め、変更を加える前に元のリポジトリの Issue で提案し、**権利者の書面による許可を得てください**。
無断での再配布はできません。条件と例外は [LICENSE](LICENSE) を参照してください。
Issue に書籍や認証情報、個人情報を添付しないでください。

本プロジェクトは Amazon とは独立しています。Kindle は Amazon の商標です。

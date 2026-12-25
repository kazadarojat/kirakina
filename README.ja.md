# KiraKina: 3D Character Studio

[English](README.md) · **日本語** · [Bahasa Indonesia](README.id.md) · [简体中文](README.zh-CN.md)

**あなたのキャラクターに命を。** 普通のウェブカメラだけで、3Dキャラクターをリアルタイムのアバターとして動かせるWindowsアプリです。仮想カメラへの出力や録画ができます。トラッキングはお使いのPC内で処理され、カメラ映像が外部に送信されることはありません。

## プレビュー

<p align="center"><img src="docs/preview.gif" alt="KiraKina" width="420"></p>

![KiraKina](docs/screenshot.png)

*VRoid Studioで作成したキャラクター「Mira」。画像の動きはシミュレーションによるもので、ウェブカメラで収録したものではありません。*

## 主な機能

- **顔:** 頭の向き、視線、左右別々のまばたき、口の形、笑顔、眉
- **手:** 両手の指を1本につき3関節、さらに手首の回転
- **全身:** 腰、背骨、腕、脚、足。360°の回転にも対応
- **自然な動き:** 揺れの軽減、自動の呼吸、手が体にめり込むのを防ぐ機能
- **出力:** 仮想カメラ、録画、写真、グリーンバックまたは透過背景

## 対応ファイル

| ファイル | 対応内容 |
| --- | --- |
| `.vrm` | 0.xと1.0に対応。表情、髪や服の揺れも再現 |
| `.fbx` `.glb` `.gltf` | ボーンが必要です。名前から自動で対応付けし、アプリ内で修正できます。表情にはブレンドシェイプが必要です |
| `.zip` | 中のキャラクターとテクスチャを自動で検出 |
| `.vroid` | VRoid Studioで一度VRMに書き出す必要があります |

## インストール

1. [Releases](https://github.com/kazadarojat/kirakina/releases/latest) からZIPをダウンロードします。
2. 右クリックして **すべて展開** を選びます。
3. `KiraKina.exe` を開きます。

64ビット版のWindows 10または11と、ウェブカメラが必要です。まだコード署名をしていないため、Windows SmartScreenの警告が表示されることがあります。

## 使い方

アプリの表示言語は現在インドネシア語のみです。ボタン名はアプリの表記のまま記載しています。

1. **Buka karakter**(キャラクターを開く): ファイルを選ぶか、ウィンドウにドラッグします。
2. **Nyalakan kamera**(カメラをオン)を押し、画面をまっすぐ見て **Kalibrasi**(キャリブレーション)を押します。
3. **Mulai kamera virtual**(仮想カメラを開始)を押し、ZoomやDiscord、OBSなどで **OBS Virtual Camera** を選びます。
4. **Rekam**(録画)は `Videos\KiraKina`、**Foto**(写真)は `Pictures\KiraKina` に保存されます。

仮想カメラには [OBS Studio](https://obsproject.com) のインストールが必要ですが、OBSを起動しておく必要はありません。

全身をトラッキングする場合は、ウェブカメラから約2〜3m離れ、頭から足まで映るように立ち、正面から光を当ててください。

## ソースからビルド

[Node.js](https://nodejs.org) 22以降が必要です。

```powershell
npm install      # 依存パッケージをインストール
npm start        # 起動
npm test         # テスト
npm run package  # KiraKina.exe を作成
```

## ライセンス

KiraKinaは [MITライセンス](LICENSE) で公開しています。

第三者のコンポーネントには、それぞれのライセンスが適用されます。[MediaPipe](https://github.com/google-ai-edge/mediapipe) と `public/models` のモデル(Apache 2.0)、[three.js](https://github.com/mrdoob/three.js)、[three-vrm](https://github.com/pixiv/three-vrm)、[Electron](https://github.com/electron/electron)、[koffi](https://koffi.dev)(MIT)。

3Dキャラクターは同梱していません。プレビュー画像のキャラクターはMITライセンスの対象外で、再利用はできません。

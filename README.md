# KiraKina: 3D Character Studio

**English** · [日本語](README.ja.md) · [Bahasa Indonesia](README.id.md) · [简体中文](README.zh-CN.md)

**Bring your character to life.** A Windows app that turns any 3D character into a live avatar using an ordinary webcam. Send it to a virtual camera, or record it. Tracking runs on your own computer; webcam images are never uploaded.

## Preview

<p align="center"><img src="docs/preview.gif" alt="KiraKina" width="420"></p>

![KiraKina](docs/screenshot.png)

*Mira, a VRoid Studio character. The motion in these images is simulated, not recorded from a webcam.*

## Features

- **Face:** head direction, gaze, separate left and right blinks, mouth shapes, smile, and eyebrows
- **Hands:** three joints per finger on both hands, plus wrist rotation
- **Full body:** hips, spine, arms, legs, and feet, including 360° turns
- **Natural movement:** jitter reduction, automatic breathing, and a guard that keeps hands out of the body
- **Output:** virtual camera, video recording, photos, and green screen or transparent backgrounds

## Supported files

| File | Support |
| --- | --- |
| `.vrm` | Full support for 0.x and 1.0, including expressions and hair and clothing physics |
| `.fbx` `.glb` `.gltf` | Needs a skeleton. Bones are matched by name and can be corrected in the app. Expressions need blendshapes |
| `.zip` | Finds the character and its textures inside the archive |
| `.vroid` | Must be exported to VRM once from VRoid Studio |

## Install

1. Download the ZIP from [Releases](https://github.com/kazadarojat/kirakina/releases/latest).
2. Right-click it and choose **Extract All**.
3. Open `KiraKina.exe`.

Requires 64-bit Windows 10 or 11 and a webcam. The app is not code-signed yet, so Windows SmartScreen may show a warning.

## How to use

The app interface is currently in Indonesian only. Button names are shown as they appear in the app.

1. **Buka karakter** (Open character): choose a file, or drag it into the window.
2. **Nyalakan kamera** (Turn on camera), look straight at the screen, then press **Kalibrasi** (Calibrate).
3. **Mulai kamera virtual** (Start virtual camera), then select **OBS Virtual Camera** in Zoom, Discord, OBS, and other apps.
4. **Rekam** (Record) saves to `Videos\KiraKina`. **Foto** (Photo) saves to `Pictures\KiraKina`.

The virtual camera needs [OBS Studio](https://obsproject.com) installed, but OBS does not have to be open.

For full-body tracking, stand about 2 to 3 metres from the webcam with your head and feet visible and light from the front.

## Build from source

Requires [Node.js](https://nodejs.org) 22 or newer.

```powershell
npm install      # install dependencies
npm start        # run
npm test         # test
npm run package  # create KiraKina.exe
```

## License

KiraKina is released under the [MIT License](LICENSE).

Third-party components keep their own licenses: [MediaPipe](https://github.com/google-ai-edge/mediapipe) and the models in `public/models` (Apache 2.0), [three.js](https://github.com/mrdoob/three.js), [three-vrm](https://github.com/pixiv/three-vrm), [Electron](https://github.com/electron/electron), and [koffi](https://koffi.dev) (MIT).

No 3D characters are included. The character shown in the preview images is not covered by the MIT License and may not be reused.

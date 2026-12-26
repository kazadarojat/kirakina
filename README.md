<p align="center"><img src="docs/logo.png" alt="KiraKina" width="128"></p>

# KiraKina: 3D Character Studio

**English** · [日本語](README.ja.md) · [Bahasa Indonesia](README.id.md) · [简体中文](README.zh-CN.md)

**Bring your character to life.** A Windows app that turns any 3D character into a live avatar using an ordinary webcam. Send it to a virtual camera, or record it. Tracking runs on your own computer; webcam images are never uploaded.

## Preview

<p align="center"><img src="docs/preview.gif" alt="KiraKina" width="420"></p>

**[Try the web version](https://kazadarojat.github.io/kirakina/)** (Edge or Chrome, camera processed on your device; no virtual camera).

![KiraKina](docs/screenshot.png)

*Mira, a VRoid Studio character. The motion in these images is simulated, not recorded from a webcam.*

## Features

- **Face:** head direction, gaze, separate left and right blinks, mouth shapes, smile, and eyebrows
- **Hands:** three joints per finger on both hands, plus wrist rotation
- **Full body:** hips, spine, arms, legs, and feet, including 360° turns
- **Natural movement:** jitter reduction, automatic breathing, and a guard that keeps hands out of the body
- **Hair that reacts to touch:** hands and fingers push the hair aside, on any character whose hair has bones. Skirts, capes, and ribbons sway too
- **Backgrounds and scenes:** use an image, a looping video, a webcam, or a virtual camera as the background. Save the character, background, lights, and framing as a scene and switch in one click
- **Hands-free details:** global shortcuts that work while another app is in front, and a relaxed pose when you leave the camera
- **Your own look:** 6 themes, 16 fonts, any accent colour, and 3 text sizes
- **Motions and props:** play a wave, a dance, or your own VRMA, FBX, or GLB motion, and attach a microphone, hat, glasses, or any 3D object
- **Guided calibration and hand gestures:** fit the sensitivity to your face step by step, and trigger expressions, motions, or scenes with a V sign or a thumb up
- **Four interface languages:** English, Japanese, Indonesian, and Simplified Chinese
- **Swap mode:** the avatar takes your place in the camera picture, with your body removed from your real background. Strict privacy shows only a background captured while nobody is in the picture. Lighting follows your camera, and small camera movements are followed
- **Virtual lighting:** three coloured lights with 8 moods such as neon, concert, and thunderstorm. They can also follow sound or the colours on your screen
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

The app follows your Windows language on first run. Change it in the **Look** tab.

1. **Open character**: choose a file, or drag it into the window.
2. **Turn on camera**, look straight at the screen, then press **Calibrate**.
3. **Start virtual camera**, then select **OBS Virtual Camera** in Zoom, Discord, OBS, and other apps.
4. **Record** saves to `Videos\KiraKina`. **Photo** saves to `Pictures\KiraKina`.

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

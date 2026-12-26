<p align="center"><img src="docs/logo.png" alt="KiraKina" width="128"></p>

# KiraKina: 3D Character Studio

[English](README.md) · [日本語](README.ja.md) · [Bahasa Indonesia](README.id.md) · **简体中文**

**让你的角色活起来。** 一款 Windows 应用，只需普通摄像头，就能让 3D 角色实时跟随你的动作。画面可以输出到虚拟摄像头，也可以录制。追踪全部在你自己的电脑上完成，摄像头画面不会上传。

## 预览

<p align="center"><img src="docs/preview.gif" alt="KiraKina" width="420"></p>

**[试用网页版](https://kazadarojat.github.io/kirakina/)**（Edge 或 Chrome，摄像头画面在本机处理；不支持虚拟摄像头）。

![KiraKina](docs/screenshot.png)

*Mira，使用 VRoid Studio 制作的角色。图中的动作为模拟生成，并非摄像头实录。*

## 功能

- **面部：** 头部朝向、视线、左右眼独立眨眼、口型、微笑和眉毛
- **手部：** 双手每根手指三个关节，以及手腕旋转
- **全身：** 髋部、脊柱、手臂、腿和脚，支持 360° 转身
- **自然动作：** 减少抖动、自动呼吸，并防止手穿进身体
- **头发会对触碰作出反应：** 手和手指会拨动头发（适用于头发带骨骼的角色）。裙子、披风和丝带也会摆动
- **背景与场景：** 可使用图片、循环视频、摄像头或虚拟摄像头作为背景。将角色、背景、灯光和构图保存为场景，一键切换
- **直播更方便：** 全局快捷键在使用其他应用时也有效；离开镜头时，角色会自动摆出放松的姿势
- **界面外观：** 6 种主题、16 种字体、自定义强调色和 3 种文字大小
- **动作与道具：** 播放挥手、跳舞，或你自己的 VRMA、FBX、GLB 动作；还可佩戴麦克风、帽子、眼镜等 3D 物件
- **引导校准与手势：** 逐步让灵敏度贴合你的脸；用剪刀手或竖起大拇指触发表情、动作或场景
- **四种界面语言：** 简体中文、英语、日语和印尼语
- **替身模式：** 从真实背景中去除你的身体，让虚拟形象站在你的位置。严格隐私模式只显示画面无人时拍下的背景，光照跟随摄像头，并能跟随摄像头的小幅移动
- **虚拟灯光：** 三盏彩色灯和 8 种氛围，例如霓虹、演唱会和雷暴，也可以跟随声音或屏幕颜色变化
- **输出：** 虚拟摄像头、视频录制、拍照，以及绿幕或透明背景

## 支持的文件

| 文件 | 支持情况 |
| --- | --- |
| `.vrm` | 完整支持 0.x 和 1.0，包括表情以及头发和服装的物理效果 |
| `.fbx` `.glb` `.gltf` | 需要带有骨骼。骨骼按名称自动匹配，可在应用内修正。表情需要 blendshape |
| `.zip` | 自动查找压缩包内的角色和贴图 |
| `.vroid` | 需要先在 VRoid Studio 中导出一次 VRM |

## 安装

1. 从 [Releases](https://github.com/kazadarojat/kirakina/releases/latest) 下载 ZIP。
2. 右键点击文件，选择 **全部解压缩**。
3. 打开 `KiraKina.exe`。

需要 64 位 Windows 10 或 11，以及摄像头。应用尚未进行代码签名，因此 Windows SmartScreen 可能会显示警告。

## 使用方法

首次启动时界面会跟随 Windows 语言，可在 **外观** 标签中更改。

1. **打开角色**：选择文件，或将文件拖入窗口。
2. 点击 **开启摄像头**，正视屏幕，然后点击 **校准**。
3. 点击 **启动虚拟摄像头**，然后在 Zoom、Discord、OBS 等应用中选择 **OBS Virtual Camera**。
4. **录制**保存到 `Videos\KiraKina`，**拍照**保存到 `Pictures\KiraKina`。

虚拟摄像头需要安装 [OBS Studio](https://obsproject.com)，但不必打开 OBS。

进行全身追踪时，请站在距离摄像头约 2 到 3 米处，确保从头到脚都在画面内，并让光线从正面照来。

## 从源代码构建

需要 [Node.js](https://nodejs.org) 22 或更高版本。

```powershell
npm install      # 安装依赖
npm start        # 运行
npm test         # 测试
npm run package  # 生成 KiraKina.exe
```

## 许可证

KiraKina 以 [MIT 许可证](LICENSE) 发布。

第三方组件适用各自的许可证：[MediaPipe](https://github.com/google-ai-edge/mediapipe) 及 `public/models` 中的模型（Apache 2.0），[three.js](https://github.com/mrdoob/three.js)、[three-vrm](https://github.com/pixiv/three-vrm)、[Electron](https://github.com/electron/electron) 和 [koffi](https://koffi.dev)（MIT）。

本项目不包含 3D 角色。预览图中的角色不在 MIT 许可证范围内，不得再次使用。

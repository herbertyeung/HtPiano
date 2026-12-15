# HtPiano

[中文](#中文) · [English](#english) · [☕ 请我喝杯咖啡 / Buy Me a Coffee](https://buymeacoffee.com/herbertyang)

## [HtPiano Web · 在线弹奏 / Play online](https://herbertyeung.github.io/HtPiano/)

无需安装，用电脑键盘、鼠标或触屏就能弹琴。也可以打开 `.htkeys` 录制，边听回放边看琴键随节奏亮起。

Play in your browser with a keyboard, mouse, or touchscreen. Open a `.htkeys` recording to hear the performance and watch the keys light up in time.

[![HtPiano Web 演奏 C 大三和弦 / Playing a C major chord in HtPiano Web](docs/htpiano-web.png)](https://herbertyeung.github.io/HtPiano/)

## Windows 桌面版 / Windows app

![HtPiano：电脑键盘与钢琴键盘 / Computer keys and piano keys](docs/keyboard.png)

## 中文

HtPiano 把普通电脑键盘变成一架采样钢琴。左手可以在字母区弹钢琴，右手用数字小键盘弹马林巴。弹到满意的一遍，就把它存下来；下次打开，不光能听到，还能看到自己按过哪些键。

### 先弹一个和弦

1. 在 Windows x64 上打开 `HtPiano.exe`。默认设置下，按 **Q、E、T** 分别是 C4、E4、G4，同时按就是 C 大三和弦。没有小键盘也能弹；屏幕上的黑白琴键可以直接用鼠标点。
2. 按住**空格**，再松开琴键，声音会延续到松开空格为止。在「演奏设置」里可以分别给两个键区选音色，也可以打开 4/4 节拍器。
3. 数字小键盘按简谱弹：默认 `1=C`。**单按左 Ctrl 降半音，单按左 Alt 升半音**。指法不变，主键区和方向键也不跟着变调。「经典」布局只隐藏电脑键盘图，不改键位。

普通电脑键盘不测压力。主键区默认轻一些，小键盘稍重；按住 **Shift** 再弹，可给新起的音加重音。录制会保留每个音的力度。旧版 v1 录制仍按原来的固定力度回放；新录制请用支持 v2 的版本打开。

### 录下这一遍

点 **录制 → 弹奏 → 停止 → 播放**。要留到下次，点**保存**，得到一个 `.htkeys` 文件。它记的是按键、音高、音色和时间，不是 WAV，也不录麦克风。用**打开**载入文件，钢琴会按原来的节奏回放，包括和弦、换调后的音高和延音；节拍器的声音不会录进去。

回放时可以暂停或拖动进度条。重新录制、打开文件或退出前，程序会询问是否保存当前录制。新的一遍如果没弹出音符，上一段仍会保留。音频输出失败时，检查设备和音色库后可以点「重试音频输出」。

### 跟着自己的录制练习

在「演奏」里录好一段，切到 **教学 → 开始跟弹**。也可以在教学模式下点 **打开**，直接跟着已有的 `.htkeys` 练习。两秒准备后，绿色提示对应左手主键区，蓝色提示对应右手的方向键、导航键和数字小键盘。音符下沿碰到金线时按下标出的键，尾端到线时松开。用鼠标录下的钢琴键会显示音名。

跟弹时只听到自己弹的音。左右手音色可随时更换，录制里的八度和小键盘调性会自动跟随进度。可以暂停、拖动进度条重复练习。停止后会恢复原来的八度和调性，切回「演奏」会恢复原来的布局。

### 运行与编译

运行现成的程序需要 Windows x64、[.NET 10 桌面运行时][dotnet] 和 [Visual C++ v14 x64 运行库][vcredist]。请保留整个程序目录，不要只复制 EXE。

从源码编译需要 Windows x64 和 **.NET 10 SDK**。[PianoNative 目录](sdk/PianoNative/)已附上 `htpiano.h` 和预编译的 `htpiano.dll`，不需要另外下载音源或编译 C++。在项目根目录运行下方命令即可。

## English

HtPiano turns a PC keyboard into a sampled piano. Play piano with one hand and marimba on the number pad with the other. Save a take and open it later to hear what you played and see the keys light up in time.

### Play a chord

1. Open `HtPiano.exe` on Windows x64. With the default layout, **Q, E and T** play C4, E4 and G4. Press them together for a C major chord. You can also click the piano keys, including the black keys. A number pad is optional.
2. Hold **Space**, play the chord and lift your fingers. The notes ring until you release Space. Open **Performance settings** to choose a voice for each hand or turn on the 4/4 metronome.
3. The number pad starts in C: **1, 2, 3** play C, D, E. Tap **left Ctrl** to transpose down a semitone or **left Alt** to transpose up. Only the number pad changes pitch. **Classic** hides the keyboard diagram without changing the fingering.

Typing keyboards do not measure pressure. The main keys play a little softer than the number pad. Hold **Shift** for an accented attack. Recordings preserve individual note velocities; v1 takes still play at their original fixed level. Use a v2-capable player for new takes.

### Keep a take

Click **Record**, play, then click **Stop** and **Play**. **Save** writes a `.htkeys` file; **Open** plays it immediately. A take stores timed key presses and musical events, not audio. Chords, instrument changes, transposed notes and sustain are preserved. The metronome click is left out.

Pause playback or drag the slider to a different part of the take. HtPiano asks about unsaved work before recording again, opening a file or closing the window. An empty recording keeps the previous take. If audio fails, check the output device and sound bank, then click **Retry audio**.

### Practice a take

Record in **Perform** mode, then choose **Practice → Start**. You can also open an existing `.htkeys` file in Practice mode. After the two-second count-in, follow the green bars for the main keys and blue bars for the navigation keys, arrows and number pad. Press the labeled key when the bar reaches the gold line. Release it when the tail reaches the line. Notes recorded on the on-screen piano show their pitch names.

Only your live playing sounds during practice. Choose either hand's instrument at any time. Octave and number pad tuning follow the take, including when you pause and seek. Stopping restores your tuning. Returning to Perform restores your previous layout.

### Run or build

To run a built copy, install the [x64 .NET 10 Desktop Runtime][dotnet] and the [Visual C++ v14 x64 Redistributable][vcredist]. Keep the application folder together: the EXE needs the native library and sample bank beside it in their original locations.

To build from source, install the **.NET 10 SDK** on Windows x64 and run the commands below from the project root. The [PianoNative directory](sdk/PianoNative/) includes the C header and prebuilt Windows x64 DLL. No separate SDK download or C++ compiler is needed.

## PowerShell

```powershell
dotnet build .\solution\HtPiano.slnx -c Release -p:Platform=x64
.\HtPiano\bin\x64\Release\net10.0-windows\HtPiano.exe
```

也可以用 Visual Studio 2026 打开 [HtPiano.slnx](solution/HtPiano.slnx)，选择 **x64** 后按 **F5**。  
In Visual Studio 2026, open [HtPiano.slnx](solution/HtPiano.slnx), select **x64** and press **F5**.

- **语言 / Languages** — 在演奏设置中切换语言。To add a translation without rebuilding, see the [JSON language pack guide](HtPiano/Languages/README.md).
- **文件关联 / File association** — 如需双击 `.htkeys` 自动播放，可为当前账户运行以下命令。To open saved takes from Explorer, register the build you intend to keep:

  ```powershell
  .\solution\Register-TakeFiles.ps1 -Executable .\HtPiano\bin\x64\Release\net10.0-windows\HtPiano.exe
  ```

## Tests / 测试

完成上述 Release 构建后，运行离线测试。加上 `--desktop` 还会用隐藏的 WPF 窗口和默认音频设备检查重试、暂停与定位，程序音量设为零。

After the Release build, run the offline tests. Add `--desktop` to also test retry, pause and seek in a hidden WPF window using the default audio device at zero app volume.

```powershell
dotnet run --project tests/HtPiano.Tests -c Release -p:Platform=x64 --no-build
dotnet run --project tests/HtPiano.Tests -c Release -p:Platform=x64 --no-build -- --desktop
```

## Nightly / 每日预发行版

多伦多时间每天 00:10，GitHub Actions 会检查 `main` 是否有影响 Windows 包的改动；无变化就跳过。有改动时，校验过的 ZIP 和 SHA-256 文件会出现在 [Releases](../../releases)，标为预发行版。正式版仍手动发布。

At 00:10 Toronto time, GitHub Actions checks `main` for changes to Windows package inputs. If there are any, a verified ZIP and SHA-256 file appear under [Releases](../../releases) as a prerelease. Stable releases are still published manually.

## 许可 / License

- **客户端和头文件**：HtPiano 客户端（包括 UI 和调用代码）以及 [`htpiano.h`](sdk/PianoNative/htpiano.h) 使用 [MIT 许可证](LICENSE)，可用于商业或非商业项目。
- **音源**：PianoNative 的 C++ 实现保持闭源。非商业项目可以使用 `htpiano.dll`，并把它**原样随自己的程序分发**。商业使用或商业分发须另行取得 Herbert Yeung 的授权。详见 [DLL 授权条款](sdk/PianoNative/DLL-LICENSE.txt)。
- **音色采样**：Salamander 钢琴采样使用 CC BY 3.0，大键琴和马林巴的 VCSL 采样使用 CC0 1.0。见[采样署名](ATTRIBUTION.md)。

- **Client and header:** The HtPiano client (UI and calling code) and [`htpiano.h`](sdk/PianoNative/htpiano.h) use the [MIT License](LICENSE). Both commercial and non-commercial projects may use them.
- **Audio engine:** The PianoNative C++ implementation is closed source. Non-commercial projects may use `htpiano.dll` and distribute it **unchanged with their application**. Commercial use or commercial distribution requires separate authorization from Herbert Yeung. See the [DLL license](sdk/PianoNative/DLL-LICENSE.txt).
- **Samples:** The Salamander piano recordings are CC BY 3.0. The VCSL harpsichord and marimba recordings are CC0 1.0. See the [sample credits](ATTRIBUTION.md).

[dotnet]: https://dotnet.microsoft.com/en-us/download/dotnet/10.0
[vcredist]: https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist

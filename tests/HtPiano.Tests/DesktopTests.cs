using System.Diagnostics;
using System.IO;
using System.Windows;
using System.Windows.Controls;

namespace HtPiano.Tests;

// Optional. Exercises the real WPF dispatcher and the default WinMM device at zero volume.
internal static class DesktopTests
{
    internal static void Run()
    {
        var app = new Application();
        UiLanguage.Initialize();
        var chinese = UiLanguage.Available.Single(pack => pack.Id == "zh-CN");
        TestAssert.Equal("重试音频输出", chinese.Strings["Lang.RetryAudio"]);
        TestAssert.Equal(UiLanguage.Get("Lang.Audio.IncompleteStereoFrame"),
            UiError.Audio(new AudioException(AudioFailure.IncompleteStereoFrame)));
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 4);
        recorder.Note(12_000, new NoteCommand(NoteCommandKind.On, 60));
        recorder.Note(72_000, new NoteCommand(NoteCommandKind.Off, 60));
        string path = Path.GetTempFileName();
        try
        {
            TakeFile.Save(path, recorder.Finish(96_000)!);
            int attempts = 0;
            NativePiano Connect()
            {
                if (++attempts == 1) throw new AudioException(AudioFailure.OpenDevice, 2);
                return new NativePiano(Path.Combine(AppContext.BaseDirectory, "instruments.htbank"));
            }

            var window = new MainWindow(Connect, path)
            {
                Opacity = 0,
                ShowActivated = false,
                ShowInTaskbar = false,
                IsHitTestVisible = false
            };
            window.VolumeSlider.Value = 0;
            Exception? failure = null;
            app.Startup += async (_, _) =>
            {
                try { await ExerciseControls(window); }
                catch (Exception error) { failure = error; }
                finally { app.Shutdown(); }
            };
            app.Run(window);
            if (failure != null) throw new InvalidOperationException("Desktop test failed.", failure);
            TestAssert.Equal(2, attempts);
        }
        finally
        {
            File.Delete(path);
        }
    }

    private static async Task ExerciseControls(MainWindow window)
    {
        await Until(() => window.RetryAudioButton.IsVisible);
        TestAssert.True(!window.RecordButton.IsEnabled);
        Click(window.RetryAudioButton);
        await Until(() => window.PlaybackSlider.Value > 0 || window.RetryAudioButton.IsVisible);
        TestAssert.True(!window.RetryAudioButton.IsVisible, window.Footer.ToolTip as string);
        Click(window.PlayTakeButton);
        window.PlaybackSlider.Value = 48_000;
        await Until(() => window.TakeStatus.Text == UiLanguage.Format("Lang.PausedProgress", "0:01", "0:02"));
        TestAssert.Equal(48_000d, window.PlaybackSlider.Value);
        Click(window.PlayTakeButton);
        await Until(() => window.RecordButton.IsEnabled);
        Click(window.RecordButton);
        TestAssert.True(!window.PlayTakeButton.IsEnabled);
        Click(window.StopTakeButton);
        TestAssert.True(window.PlayTakeButton.IsEnabled);
        TestAssert.Equal(UiLanguage.Get("Lang.PreviousTakeKept"), window.TakeStatus.Text);
    }

    private static void Click(Button button)
    {
        TestAssert.True(button.IsEnabled, button.Name);
        button.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
    }

    private static async Task Until(Func<bool> condition)
    {
        var timer = Stopwatch.StartNew();
        while (!condition())
        {
            if (timer.Elapsed > TimeSpan.FromSeconds(5)) throw new TimeoutException();
            await Task.Delay(15);
        }
    }
}

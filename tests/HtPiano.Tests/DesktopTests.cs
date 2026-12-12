using System.Collections.Concurrent;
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
        recorder.KeyFace(12_000, 0x10, true, PlayingZone.Main);
        recorder.Note(24_000, new NoteCommand(NoteCommandKind.On, 60, PlayingZone.Right, 94));
        recorder.KeyFace(24_000, 0x4F, true, PlayingZone.Right);
        recorder.Note(60_000, new NoteCommand(NoteCommandKind.Off, 60, PlayingZone.Right));
        recorder.KeyFace(60_000, 0x4F, false, PlayingZone.Right);
        recorder.Note(72_000, new NoteCommand(NoteCommandKind.Off, 60));
        recorder.KeyFace(72_000, 0x10, false, PlayingZone.Main);
        recorder.SetOctave(78_000, 5);
        recorder.SetKeypadTuning(78_000, -2);
        string path = Path.GetTempFileName();
        try
        {
            TakeFile.Save(path, recorder.Finish(96_000)!);
            int attempts = 0;
            var notes = new ConcurrentQueue<(uint Zone, uint Pitch)>();
            NativePiano Connect()
            {
                if (++attempts == 1) throw new AudioException(AudioFailure.OpenDevice, 2);
                return new NativePiano(Path.Combine(AppContext.BaseDirectory, "instruments.htbank"), events =>
                {
                    const uint keyDown = 1; // HP_KEY_DOWN in htpiano.h
                    foreach (PianoEvent change in events)
                    {
                        if (change.Type != keyDown) continue;
                        notes.Enqueue((change.Zone, change.MidiNote));
                    }
                });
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
                try
                {
                    await ExerciseControls(window);
                    int playbackAttacks = notes.Count;
                    TestAssert.True(playbackAttacks >= 2, "The sampler did not report both recorded notes.");
                    await ExercisePractice(window);
                    TestAssert.Equal(playbackAttacks, notes.Count, "The guide played the recorded notes.");
                    notes.Clear();
                    await EnterPractice(window);
                    Click(window.PlayTakeButton);
                    Click(window.PlayTakeButton);
                    window.PlaybackSlider.Value = 82_000;
                    var q = new PerformanceKey(0x10, 0);
                    var padOne = new PerformanceKey(0x4F, 0);
                    window.PlayDiagramPointer(q, true);
                    window.PlayDiagramPointer(padOne, true);
                    await Until(() => notes.Count >= 2);
                    TestAssert.True(notes.SequenceEqual([(0u, 72u), (1u, 70u)]),
                        "Live keys must use the recorded octave and pad tuning with the player's chosen instruments.");
                    window.PlayDiagramPointer(q, false);
                    window.PlayDiagramPointer(padOne, false);
                    Click(window.StopTakeButton);
                    ReturnToPerformance(window, 1);
                }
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

    private static async Task ExercisePractice(MainWindow window)
    {
        await EnterPractice(window);
        var timer = Stopwatch.StartNew();
        Click(window.PlayTakeButton);
        TestAssert.Equal(UiLanguage.Get("Lang.Pause"), window.PlayTakeLabel.Text);
        TestAssert.True(window.PlaybackSlider.IsVisible && window.PlaybackSlider.IsEnabled);
        TestAssert.Equal(96_000d, window.PlaybackSlider.Maximum);
        TestAssert.True(!window.RecordButton.IsEnabled);
        TestAssert.True(window.PracticeMainInstrument.IsVisible && window.PracticeMainInstrument.IsEnabled);
        TestAssert.True(window.PracticeRightInstrument.IsVisible && window.PracticeRightInstrument.IsEnabled);
        window.PracticeMainInstrument.SelectedIndex = (int)Instrument.Harpsichord;
        window.PracticeRightInstrument.SelectedIndex = (int)Instrument.Marimba;
        TestAssert.Equal((int)Instrument.Harpsichord, window.MainInstrument.SelectedIndex);
        TestAssert.Equal((int)Instrument.Marimba, window.RightInstrument.SelectedIndex);

        await Until(() => window.PlaybackSlider.Value > 0);
        TestAssert.True(timer.Elapsed >= TimeSpan.FromSeconds(2), "The guide skipped its two-second count-in.");
        await Until(() => window.PlaybackSlider.Value >= 24_000);
        Click(window.PlayTakeButton);
        TestAssert.Equal(UiLanguage.Get("Lang.Resume"), window.PlayTakeLabel.Text);
        window.PlaybackSlider.Value = 48_000;
        window.Width = 860;
        window.Height = 700;
        await Task.Delay(80); // Allow multiple dispatcher ticks to catch a moving paused guide.
        TestAssert.Equal(48_000d, window.PlaybackSlider.Value);
        TestAssert.True(window.Waterfall.ActualHeight >= 90);
        window.PlaybackSlider.Value = 82_000;
        TestAssert.Equal("5", window.OctaveValue.Text);
        TestAssert.Equal(10, window.ComputerKeys.KeySignaturePitchClass);
        window.PlaybackSlider.Value = 48_000;
        TestAssert.Equal("4", window.OctaveValue.Text);
        TestAssert.Equal(0, window.ComputerKeys.KeySignaturePitchClass);
        Click(window.PlayTakeButton);
        TestAssert.Equal(UiLanguage.Get("Lang.Pause"), window.PlayTakeLabel.Text);
        await Until(() => window.PlaybackSlider.Value > 48_000);
        Click(window.StopTakeButton);
        TestAssert.Equal(UiLanguage.Get("Lang.StartPractice"), window.PlayTakeLabel.Text);
        TestAssert.True(!window.StopTakeButton.IsEnabled && !window.RecordButton.IsEnabled);
        Click(window.PlayTakeButton);
        window.PlaybackSlider.Value = 85_000;
        await Until(() => !window.StopTakeButton.IsEnabled);
        TestAssert.Equal("4", window.OctaveValue.Text);
        TestAssert.Equal(0, window.ComputerKeys.KeySignaturePitchClass);
        ReturnToPerformance(window, 0);

        window.LayoutPicker.SelectedIndex = 1;
        window.MainInstrument.SelectedIndex = (int)Instrument.Marimba;
        window.RightInstrument.SelectedIndex = (int)Instrument.Harpsichord;
        await EnterPractice(window);
        TestAssert.Equal((int)Instrument.Marimba, window.PracticeMainInstrument.SelectedIndex);
        TestAssert.Equal((int)Instrument.Harpsichord, window.PracticeRightInstrument.SelectedIndex);
        Click(window.PlayTakeButton);
        TestAssert.True(window.StopTakeButton.IsEnabled);
        ReturnToPerformance(window, 1);
        TestAssert.Equal(0d, window.VolumeSlider.Value);
    }

    private static async Task EnterPractice(MainWindow window)
    {
        TestAssert.True(window.PracticeMode.IsEnabled);
        window.PracticeMode.IsChecked = true;
        await Until(() => window.Waterfall.IsVisible && window.Waterfall.ActualHeight > 0);
        TestAssert.True(!window.RecordButton.IsEnabled);
        TestAssert.Equal(UiLanguage.Get("Lang.StartPractice"), window.PlayTakeLabel.Text);
    }

    private static void ReturnToPerformance(MainWindow window, int layout)
    {
        TestAssert.True(window.PerformMode.IsEnabled);
        window.PerformMode.IsChecked = true;
        TestAssert.True(!window.Waterfall.IsVisible && !window.StopTakeButton.IsEnabled);
        TestAssert.True(window.RecordButton.IsEnabled && window.PlayTakeButton.IsEnabled);
        TestAssert.Equal(UiLanguage.Get("Lang.Play"), window.PlayTakeLabel.Text);
        TestAssert.Equal(layout, window.LayoutPicker.SelectedIndex);
        TestAssert.Equal(layout == 0, window.ComputerPanel.IsVisible);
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

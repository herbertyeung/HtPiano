using System.Windows;
using System.Windows.Controls;

namespace HtPiano;

public partial class MainWindow
{
    private bool PracticeLayout => PracticeMode.IsChecked == true;
    private bool HasTimeline => _session.IsPlaying || _session.IsPracticing;
    private IReadOnlyList<int>? PracticeBindings => _session.IsPracticing ? _session.Current?.ClassicKeys : null;
    private PracticeGuide? _guide;
    private (int Octave, int Semitones) _beforePractice;
    private WindowLayout _performanceWindow;
    private WindowLayout? _practiceWindow;
    private long? _lastPracticeFrame;

    private void ChangeMode(object sender, RoutedEventArgs args)
    {
        if (HasTimeline) EndPlayback();
        ResetPlaying();
        // Practice can use the full height for the guide. Keep the two performance
        // layouts intact, including the compact keyboard's content-based sizing.
        WindowLayout next;
        if (PracticeLayout)
        {
            _performanceWindow = new WindowLayout(this);
            next = _practiceWindow ?? (_classic ? _multiRowLayout : _performanceWindow);
            next.MinHeight = Math.Max(700, next.MinHeight);
            next.Bounds.Height = Math.Max(next.MinHeight, next.Bounds.Height);
        }
        else
        {
            _practiceWindow = new WindowLayout(this);
            next = _performanceWindow;
        }

        SettingsPanel.Visibility = PracticeLayout ? Visibility.Collapsed : Visibility.Visible;
        PracticeTools.Visibility = GuidePanel.Visibility = PracticeLayout ? Visibility.Visible : Visibility.Collapsed;
        GuideRow.Height = PracticeLayout ? new GridLength(1, GridUnitType.Star) : new GridLength(0);
        PianoRow.Height = PracticeLayout ? new GridLength(94) : new GridLength(1, GridUnitType.Star);
        PianoCaption.Visibility = PracticeLayout ? Visibility.Collapsed : Visibility.Visible;
        foreach (PianoKey key in _keys) key.SetPracticeLayout(PracticeLayout);
        ComputerKeys.SetPracticeLayout(PracticeLayout);
        if (PracticeLayout) ShowPracticeReady();

        UpdateTakeControls();
        RefreshTakeText();
        RefreshLayout();
        RefreshPlayState();
        ApplyMetronome();
        UpdateFooter();
        RestoreWindowLayout(next);
    }

    private void ShowPracticeReady()
    {
        Waterfall.Show(null, 0, ComputerKeys, _piano, _keys);
        GuideHint.SetResourceReference(TextBlock.TextProperty,
            _session.Current == null ? "Lang.PracticeEmpty" : "Lang.PracticeReady");
        GuideHint.Visibility = Visibility.Visible;
    }

    private void StartPractice(PerformanceTake take)
    {
        _beforePractice = (_piano.Octave, _keypadTuning.Semitones);
        _guide = new PracticeGuide(take);
        GuideHint.Visibility = Visibility.Collapsed;
        _lastPracticeFrame = null;
        _session.StartPractice();
        UpdatePracticePosition();
        if (PracticeBindings != null) RefreshLayout();
    }

    private void EndPractice()
    {
        ResetPlaying();
        _guide = null;
        ApplyPracticeTuning(_beforePractice);
        ShowPracticeReady();
    }

    private void UpdatePracticePosition()
    {
        if (_guide == null || _session.Current is not { } take) return;
        long frame = _session.PracticeFrame;
        if (!_draggingPlayback && !_session.IsPaused && frame >= take.DurationFrames)
        {
            EndPlayback();
            return;
        }

        if (_lastPracticeFrame != frame)
        {
            ApplyPracticeTuning(_guide.TuningAt(Math.Max(0, frame)));
            Waterfall.Show(_guide, frame, ComputerKeys, _piano, _keys);
            _lastPracticeFrame = frame;
        }
        if (_draggingPlayback) return;

        SetPlaybackPosition(Math.Max(0, frame));
        long second = (long)Math.Floor((double)frame / AudioFormat.SampleRate);
        if (second == _displayedSecond) return;
        _displayedSecond = second;
        RefreshTakeText();
    }

    private void ApplyPracticeTuning((int Octave, int Semitones) tuning)
    {
        if (tuning == (_piano.Octave, _keypadTuning.Semitones)) return;
        if (_piano.Octave != tuning.Octave)
        {
            _piano.SetOctave(tuning.Octave);
            ClearLocalInput();
        }
        _keypadTuning.Restore(tuning.Semitones, tuning.Octave);
        ComputerKeys.KeySignaturePitchClass = _keypadTuning.PitchClass;
        RefreshLayout();
        RefreshPlayState();
    }

    // Input can land between animation ticks, especially around a recorded octave change.
    private void SyncPracticeInput()
    {
        if (_guide != null)
            ApplyPracticeTuning(_guide.TuningAt(Math.Max(0, _session.PracticeFrame)));
    }
}

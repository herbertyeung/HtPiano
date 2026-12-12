using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Windows.Threading;

namespace HtPiano;

public partial class MainWindow
{
    private static readonly Geometry PlayIcon = Geometry.Parse("M1,0 L12,7 1,14 Z");
    private static readonly Geometry PauseIcon = Geometry.Parse("M1,0 H5 V14 H1 Z M8,0 H12 V14 H8 Z");
    private readonly DispatcherTimer _takeTimer = new(DispatcherPriority.Input)
    {
        Interval = TimeSpan.FromMilliseconds(16)
    };
    private readonly TakeSession _session = new();
    private readonly List<int> _soundingPitches = [];
    private ReplayState? _replay;
    private bool _repaintAfterTap;
    private bool _draggingPlayback;
    private bool _settingPlaybackPosition;
    private bool _seeking;
    private long _displayedSecond = -1;
    private UiMessage _idleTakeStatus = new("Lang.NoRecording");

    private void SendPlayedNote(NoteCommand note)
    {
        long frame = AudioFormat.InputFrame();
        _audio?.Send(note, frame);
        _session.Note(note, frame);
    }

    private void RecordTake(object sender, RoutedEventArgs args)
    {
        if (PracticeLayout || !_session.IsIdle || !_audioReady || !ConfirmUnsavedTake(closing: false, out bool discard)) return;
        // The audio worker may have failed while the save dialog was open.
        if (!_audioReady) return;
        ResetPlaying();
        if (!_session.TryStartRecording((Instrument)MainInstrument.SelectedIndex,
                (Instrument)RightInstrument.SelectedIndex, _piano.Octave, _keypadTuning.Semitones, discard)) return;
        _displayedSecond = -1;
        UpdateElapsed(0);
        UpdateTakeControls();
        _takeTimer.Start();
    }

    private void StopTake(object sender, RoutedEventArgs args)
    {
        if (_session.IsRecording) FinishRecording();
        else if (HasTimeline) EndPlayback();
    }

    private void RecordingLimitReached()
    {
        // This callback can run inside a press/release. Leave the input owner intact.
        _takeTimer.Stop();
        SetIdleTakeStatus(new("Lang.RecordingLimit"));
        UpdateTakeControls();
    }

    private void FinishRecording()
    {
        PerformanceTake? finished = _session.FinishRecording();
        _takeTimer.Stop();
        ResetPlaying();
        if (finished == null)
            SetIdleTakeStatus(_session.Current == null ? new("Lang.NoNotesRecorded")
                : new("Lang.PreviousTakeKept"));
        else
        {
            string duration = FormatTime(finished.DurationFrames);
            SetIdleTakeStatus(new("Lang.RecordedDuration", duration));
        }
        UpdateTakeControls();
    }

    private void PlayTake(object sender, RoutedEventArgs args)
    {
        if (HasTimeline) TogglePlaybackPause();
        else StartTakePlayback();
    }

    private void TogglePlaybackPause()
    {
        bool paused = _session.TogglePause();
        if (_session.IsPlaying) _audio?.SetPlaybackPaused(paused);
        else UpdatePracticePosition();
        UpdatePlayButton();
        RefreshTakeText();
    }

    private void StartTakePlayback()
    {
        if (!_audioReady || _audio == null || !_session.IsIdle || _session.Current is not { } take) return;

        ResetPlaying();
        SetPlaybackPosition(0);
        _displayedSecond = -1;
        PlaybackSlider.SmallChange = AudioFormat.SampleRate;
        PlaybackSlider.LargeChange = 5 * AudioFormat.SampleRate;
        PlaybackSlider.Maximum = take.DurationFrames;
        if (PracticeLayout)
        {
            StartPractice(take);
        }
        else
        {
            _session.StartPlayback();
            _replay = new ReplayState(take);
            _repaintAfterTap = false;
            if (!_classic) ComputerKeys.BeginPlayback(take.ClassicKeys);
            UpdateReplayKeyLabels(_replay);
            _audio.StartPlayback(take);
            DrawPlaybackBoard(_replay, layout: true);
            UpdateElapsed(0);
        }
        UpdateTakeControls();
        _takeTimer.Start();
    }

    private void EndPlayback()
    {
        if (_session.IsPracticing)
            EndPractice();
        else
        {
            _audio?.StopPlayback();
            ComputerKeys.EndPlayback();
            ComputerKeys.KeySignaturePitchClass = _keypadTuning.PitchClass;
        }
        _session.StopPlayback();
        _replay = null;
        _draggingPlayback = false;
        _takeTimer.Stop();
        RefreshLayout();
        RefreshPlayState();
        SetIdleTakeStatus(new("Lang.ReadyToPlay", FormatTime(_session.Current!.DurationFrames)));
        UpdateTakeControls();
    }

    private void UpdateTakeControls()
    {
        bool idle = _session.IsIdle;
        bool playing = _session.IsPlaying;
        PracticeMode.IsEnabled = !_session.IsRecording;
        RecordButton.IsEnabled = _audioReady && idle && !PracticeLayout;
        RecordButton.Visibility = PracticeLayout ? Visibility.Collapsed : Visibility.Visible;
        OpenTakeButton.SetResourceReference(ToolTipProperty, PracticeLayout ? "Lang.PracticeOpen" : "Lang.OpenTakeTip");
        StopTakeButton.IsEnabled = !idle;
        PlayTakeButton.IsEnabled = _audioReady && !_session.IsRecording && _session.Current != null;
        PlaybackSlider.Visibility = HasTimeline ? Visibility.Visible : Visibility.Collapsed;
        UpdatePlayButton();
        SaveTakeButton.IsEnabled = idle && _session.Current != null;
        OpenTakeButton.IsEnabled = idle && _audioReady;
        LayoutPicker.IsEnabled = !playing;
        ComputerPanel.IsEnabled = !playing;
        Board.IsHitTestVisible = !playing;
        MainInstrument.IsEnabled = RightInstrument.IsEnabled = !playing;
        SustainButton.IsEnabled = MetronomeToggle.IsEnabled = TempoSlider.IsEnabled = !playing;
        OctaveDown.IsEnabled = !playing && _piano.Octave > PianoInput.MinOctave;
        OctaveUp.IsEnabled = !playing && _piano.Octave < PianoInput.MaxOctave;
    }

    private void UpdatePlayButton()
    {
        string label = HasTimeline ? (_session.IsPaused ? "Lang.Resume" : "Lang.Pause")
            : PracticeLayout ? "Lang.StartPractice" : "Lang.Play";
        PlayTakeLabel.SetResourceReference(TextBlock.TextProperty, label);
        PlayTakeButton.SetResourceReference(AutomationProperties.NameProperty, HasTimeline || PracticeLayout ? label : "Lang.PlayLastTake");
        PlayTakeIcon.Data = HasTimeline && !_session.IsPaused ? PauseIcon : PlayIcon;
    }

    private void PlaybackDragStarted(object sender, DragStartedEventArgs args) =>
        _draggingPlayback = HasTimeline;

    private void PlaybackDragCompleted(object sender, DragCompletedEventArgs args)
    {
        if (!_draggingPlayback) return;
        _draggingPlayback = false;
        if (args.Canceled || args.HorizontalChange == 0) UpdateTakePosition(null, EventArgs.Empty);
        else SeekTake(PlaybackSlider.Value);
    }

    private void PlaybackSliderChanged(object sender, RoutedPropertyChangedEventArgs<double> args)
    {
        if (!HasTimeline || _settingPlaybackPosition) return;
        if (_draggingPlayback) UpdateElapsed(FrameFromSlider(args.NewValue, _session.Current!.DurationFrames));
        else SeekTake(args.NewValue);
    }

    private static long FrameFromSlider(double position, long duration) =>
        position >= duration ? duration : (long)position;

    private void SeekTake(double position)
    {
        if (_session.Current is not { } take) return;
        long frame = FrameFromSlider(position, take.DurationFrames);
        if (_session.IsPracticing)
        {
            ResetPlaying();
            _session.SeekPractice(frame);
            UpdatePracticePosition();
            return;
        }
        if (_replay == null || _audio == null) return;
        _audio.SeekPlayback(frame);
        _replay.Seek(frame);
        UpdateReplayKeyLabels(_replay);
        DrawPlaybackBoard(_replay, layout: true);
        ComputerKeys.ShowReplayKeys(_replay.Keys, _replay.KeyAttacks);
        UpdateElapsed(frame, seeking: true);
    }

    private void SetPlaybackPosition(long frame)
    {
        _settingPlaybackPosition = true;
        PlaybackSlider.Value = frame;
        _settingPlaybackPosition = false;
    }

    private void UpdateTakePosition(object? sender, EventArgs args)
    {
        if (_session.IsPracticing)
        {
            UpdatePracticePosition();
            return;
        }
        if (_session.IsRecording)
        {
            UpdateElapsed(_session.RecordingFrame);
            return;
        }

        if (_replay == null || _audio == null) return;
        PlaybackProgress progress = _audio.PlaybackProgress();
        if (progress.SeekTarget is long target)
        {
            if (!_draggingPlayback)
            {
                SetPlaybackPosition(target);
                UpdateElapsed(target, seeking: true);
            }
            return;
        }
        if (progress.Finished && !_draggingPlayback)
        {
            EndPlayback();
            return;
        }

        // Follow completed audio buffers even if dispatcher ticks are delayed.
        long frame = progress.Frames;
        int previousOctave = _replay.Octave;
        int previousTuning = _replay.KeypadSemitones;
        if (_replay.Advance(frame) || _repaintAfterTap)
        {
            if (previousOctave != _replay.Octave || previousTuning != _replay.KeypadSemitones)
                UpdateReplayKeyLabels(_replay);
            DrawPlaybackBoard(_replay, previousOctave != _replay.Octave);
            ComputerKeys.ShowReplayKeys(_replay.Keys, _replay.KeyAttacks);
            _repaintAfterTap |= !_replay.KeyAttacks.IsSubsetOf(_replay.Keys);
            _replay.ClearAttacks();
        }
        if (!_draggingPlayback)
        {
            SetPlaybackPosition(frame);
            UpdateElapsed(frame);
        }
    }

    private void UpdateReplayKeyLabels(ReplayState replay)
    {
        int baseNote = 12 * (replay.Octave + 1);
        ComputerKeys.KeySignaturePitchClass = (replay.KeypadSemitones + 12) % 12;
        ComputerKeys.UpdateNotes(replay.Octave, offset => MidiLabel(baseNote + offset), replay.KeypadSemitones);
    }

    private void DrawPlaybackBoard(ReplayState replay, bool layout)
    {
        int baseNote = 12 * (replay.Octave + 1);
        int top = Math.Min(PianoInput.HighestOffset, 127 - baseNote);
        _soundingPitches.Clear();
        bool changed = layout;
        _repaintAfterTap = false;
        foreach (PianoKey key in _keys)
        {
            int midi = baseNote + key.Offset;
            bool visible = key.Offset <= top;
            if (layout)
            {
                key.Visibility = visible ? Visibility.Visible : Visibility.Collapsed;
                if (visible) key.UpdateLabel(MidiLabel(midi), null, compact: true);
            }
            bool sounding = visible && replay.IsSounding(midi);
            // A complete tap can land between two UI ticks. Show its attack once.
            if (!sounding && visible && replay.WasAttacked(midi))
            {
                sounding = true;
                _repaintAfterTap = true;
            }
            changed |= key.ShowPlaybackState(sounding);
            if (sounding) _soundingPitches.Add(midi);
        }

        if (layout)
        {
            RangeLabel.Text = $"{MidiLabel(baseNote + PianoInput.LowestOffset)} – {MidiLabel(baseNote + top)}";
            SetLiveText(OctaveValue, replay.Octave.ToString());
        }
        if (changed)
        {
            int count = _soundingPitches.Count;
            SetLiveText(ActiveNotes, count == 0 ? " " : string.Join("  ·  ", _soundingPitches.Select(MidiLabel)));
            SetLiveText(NotesStatus, ActiveNoteCount(count));
        }
    }

    private void UpdateElapsed(long frame, bool seeking = false)
    {
        long seconds = frame / AudioFormat.SampleRate;
        if (seconds == _displayedSecond && _seeking == seeking) return;
        _seeking = seeking;
        _displayedSecond = seconds;
        RefreshTakeText();
    }

    private void SetIdleTakeStatus(UiMessage status)
    {
        _idleTakeStatus = status;
        RefreshTakeText();
    }

    private void RefreshTakeText()
    {
        if (_session.IsIdle)
        {
            SetLiveText(TakeStatus, _idleTakeStatus.Display);
            return;
        }

        string elapsed = FormatTime(Math.Max(0, _displayedSecond) * AudioFormat.SampleRate);
        if (_session.IsPracticing)
        {
            string status = _displayedSecond < 0 && !_session.IsPaused
                ? UiLanguage.Format("Lang.PracticeCount", -_displayedSecond)
                : UiLanguage.Format(_session.IsPaused ? "Lang.PausedProgress" : "Lang.PracticeProgress",
                    elapsed, FormatTime(_session.Current!.DurationFrames));
            SetLiveText(TakeStatus, status);
            return;
        }
        string text = _session.IsPlaying
            ? UiLanguage.Format(_seeking ? "Lang.SeekingProgress" : _session.IsPaused ? "Lang.PausedProgress" : "Lang.PlaybackProgress",
                elapsed, FormatTime(_session.Current!.DurationFrames))
            : UiLanguage.Format("Lang.RecordingProgress", elapsed);
        SetLiveText(TakeStatus, text);
    }

    private static string FormatTime(long frame)
    {
        long seconds = frame / AudioFormat.SampleRate;
        return $"{seconds / 60}:{seconds % 60:00}";
    }
}

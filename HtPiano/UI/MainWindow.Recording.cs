using System.Diagnostics;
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
    private readonly bool[,] _replayNotes = new bool[2, 128];
    private readonly bool[,] _newAttacks = new bool[2, 128];
    private readonly HashSet<int> _replayKeys = [];
    private readonly HashSet<int> _keyAttacks = [];
    private readonly List<int> _soundingPitches = [];
    private bool _repaintAfterTap;
    private readonly Stopwatch _recordingClock = new();
    private TakeRecorder? _recorder;
    private PerformanceTake? _take;
    private bool _playingTake;
    private bool _pausedTake;
    private bool _draggingPlayback;
    private bool _settingPlaybackPosition;
    private bool _audioReady;
    private int _replayOctave;
    private int _replayKeypadSemitones;
    private int _nextVisualEvent;
    private long _displayedSecond = -1;
    private UiMessage _idleTakeStatus = new("Lang.NoRecording");

    private long RecordingFrame => _recordingClock.Elapsed.Ticks * AudioFormat.SampleRate / TimeSpan.TicksPerSecond;

    private void SendPlayedNote(NoteCommand note)
    {
        _audio?.Send(note);
        _recorder?.Note(RecordingFrame, note);
        CheckRecordingCapacity();
    }

    private void RecordKeyFace(int scanCode, bool down, PlayingZone zone)
    {
        _recorder?.KeyFace(RecordingFrame, scanCode, down, zone);
        CheckRecordingCapacity();
    }

    private void RecordKeypadTuning()
    {
        _recorder?.SetKeypadTuning(RecordingFrame, _keypadTuning.Semitones);
        CheckRecordingCapacity();
    }

    private void RecordTake(object sender, RoutedEventArgs args)
    {
        if (!_audioReady || _playingTake || _recorder != null) return;

        // Do not import notes or a pedal already held before pressing Record.
        ResetPlaying();
        _recorder = new TakeRecorder((Instrument)MainInstrument.SelectedIndex,
            (Instrument)RightInstrument.SelectedIndex, _piano.Octave, _keypadTuning.Semitones);
        _recordingClock.Restart();
        _displayedSecond = -1;
        UpdateElapsed(0);
        UpdateTakeControls();
        _takeTimer.Start();
    }

    private void StopTake(object sender, RoutedEventArgs args)
    {
        if (_recorder != null) FinishRecording();
        else if (_playingTake) EndPlayback();
    }

    private void CheckRecordingCapacity()
    {
        if (_recorder?.IsFull == true)
        {
            // This can run inside a press/release notification; don't reset its input owner.
            FinishRecording(resetPlaying: false);
            SetIdleTakeStatus(new("Lang.RecordingLimit"));
        }
    }

    private void FinishRecording(bool resetPlaying = true)
    {
        if (_recorder is not { } recorder) return;

        _recordingClock.Stop();
        _recorder = null;
        PerformanceTake? finished = recorder.Finish(RecordingFrame);
        _takeTimer.Stop();
        // Stop silences any keys still held; Finish already captured their final releases.
        if (resetPlaying) ResetPlaying();
        if (finished != null)
        {
            _take = finished;
            _takeNeedsSaving = true;
        }
        if (finished == null)
            SetIdleTakeStatus(_take == null ? new("Lang.NoNotesRecorded")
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
        if (!_playingTake)
        {
            StartTakePlayback();
            return;
        }

        _pausedTake = !_pausedTake;
        _audio?.SetPlaybackPaused(_pausedTake);
        UpdatePlayButton();
        RefreshTakeText();
    }

    private void StartTakePlayback()
    {
        if (!_audioReady || _take == null || _audio == null || _playingTake || _recorder != null) return;

        ResetPlaying();
        ResetReplayVisuals(_take);
        _displayedSecond = -1;
        PlaybackSlider.SmallChange = AudioFormat.SampleRate;
        PlaybackSlider.LargeChange = 5 * AudioFormat.SampleRate;
        PlaybackSlider.Maximum = _take.DurationFrames;
        SetPlaybackPosition(0);
        _playingTake = true;
        if (!_classic) ComputerKeys.BeginPlayback(_take.ClassicKeys);
        UpdateReplayKeyLabels();
        _audio.StartPlayback(_take);
        UpdateTakeControls();
        DrawPlaybackBoard(layout: true);
        UpdateElapsed(0);
        _takeTimer.Start();
    }

    private void ResetReplayVisuals(PerformanceTake take)
    {
        Array.Clear(_replayNotes);
        Array.Clear(_newAttacks);
        _replayKeys.Clear();
        _keyAttacks.Clear();
        _repaintAfterTap = false;
        _nextVisualEvent = 0;
        _replayOctave = take.InitialOctave;
        _replayKeypadSemitones = take.InitialKeypadSemitones;
    }

    private void EndPlayback()
    {
        _audio?.StopPlayback();
        ComputerKeys.EndPlayback();
        ComputerKeys.KeySignaturePitchClass = _keypadTuning.PitchClass;
        _playingTake = false;
        _pausedTake = false;
        _draggingPlayback = false;
        _takeTimer.Stop();
        Array.Clear(_replayNotes);
        RefreshLayout();
        RefreshPlayState();
        string duration = _take == null ? "" : FormatTime(_take.DurationFrames);
        SetIdleTakeStatus(_take == null ? new("Lang.NoRecording") : new("Lang.ReadyToPlay", duration));
        UpdateTakeControls();
    }

    private void UpdateTakeControls()
    {
        bool idle = !_playingTake && _recorder == null;
        RecordButton.IsEnabled = _audioReady && idle;
        StopTakeButton.IsEnabled = !idle;
        PlayTakeButton.IsEnabled = _audioReady && _recorder == null && _take != null;
        PlaybackSlider.Visibility = _playingTake ? Visibility.Visible : Visibility.Collapsed;
        UpdatePlayButton();
        SaveTakeButton.IsEnabled = idle && _take != null;
        OpenTakeButton.IsEnabled = idle && _audioReady;
        LayoutPicker.IsEnabled = !_playingTake;
        ComputerPanel.IsEnabled = !_playingTake;
        Board.IsHitTestVisible = !_playingTake;
        MainInstrument.IsEnabled = RightInstrument.IsEnabled = !_playingTake;
        SustainButton.IsEnabled = MetronomeToggle.IsEnabled = TempoSlider.IsEnabled = !_playingTake;
        OctaveDown.IsEnabled = !_playingTake && _piano.Octave > PianoInput.MinOctave;
        OctaveUp.IsEnabled = !_playingTake && _piano.Octave < PianoInput.MaxOctave;
    }

    private void UpdatePlayButton()
    {
        string label = !_playingTake ? "Lang.Play" : _pausedTake ? "Lang.Resume" : "Lang.Pause";
        PlayTakeLabel.SetResourceReference(TextBlock.TextProperty, label);
        PlayTakeButton.SetResourceReference(AutomationProperties.NameProperty, _playingTake ? label : "Lang.PlayLastTake");
        PlayTakeIcon.Data = _playingTake && !_pausedTake ? PauseIcon : PlayIcon;
    }

    private void PlaybackDragStarted(object sender, DragStartedEventArgs args) =>
        _draggingPlayback = _playingTake;

    private void PlaybackDragCompleted(object sender, DragCompletedEventArgs args)
    {
        if (!_draggingPlayback) return;
        _draggingPlayback = false;
        if (args.Canceled || args.HorizontalChange == 0) UpdateTakePosition(null, EventArgs.Empty);
        else SeekTake(PlaybackSlider.Value);
    }

    private void PlaybackSliderChanged(object sender, RoutedPropertyChangedEventArgs<double> args)
    {
        if (!_playingTake || _settingPlaybackPosition) return;
        if (_draggingPlayback) UpdateElapsed(FrameFromSlider(args.NewValue, _take!.DurationFrames));
        else SeekTake(args.NewValue);
    }

    private static long FrameFromSlider(double position, long duration) =>
        position >= duration ? duration : (long)position;

    private void SeekTake(double position)
    {
        if (!_playingTake || _take is not { } take || _audio == null) return;
        long frame = FrameFromSlider(position, take.DurationFrames);
        _audio.SeekPlayback(take, frame);
        ResetReplayVisuals(take);
        while (_nextVisualEvent < take.Events.Count && take.Events[_nextVisualEvent].Frame <= frame)
            ApplyVisualEvent(take.Events[_nextVisualEvent++], showAttacks: false);
        UpdateReplayKeyLabels();
        DrawPlaybackBoard(layout: true);
        ComputerKeys.ShowReplayKeys(_replayKeys, _keyAttacks);
        UpdateElapsed(frame);
    }

    private void SetPlaybackPosition(long frame)
    {
        _settingPlaybackPosition = true;
        PlaybackSlider.Value = frame;
        _settingPlaybackPosition = false;
    }

    private void UpdateTakePosition(object? sender, EventArgs args)
    {
        if (_recorder != null)
        {
            UpdateElapsed(RecordingFrame);
            return;
        }

        if (!_playingTake || _take == null || _audio == null) return;
        var (frame, finished) = _audio.PlaybackProgress();
        if (finished && !_draggingPlayback)
        {
            EndPlayback();
            return;
        }

        // Use the driver's completed audio frames, not dispatcher ticks, as the visual clock.
        int firstEvent = _nextVisualEvent;
        int previousOctave = _replayOctave;
        int previousTuning = _replayKeypadSemitones;
        while (_nextVisualEvent < _take.Events.Count && _take.Events[_nextVisualEvent].Frame <= frame)
            ApplyVisualEvent(_take.Events[_nextVisualEvent++]);
        if (_nextVisualEvent != firstEvent || _repaintAfterTap)
        {
            if (previousOctave != _replayOctave || previousTuning != _replayKeypadSemitones)
                UpdateReplayKeyLabels();
            DrawPlaybackBoard(previousOctave != _replayOctave);
            ComputerKeys.ShowReplayKeys(_replayKeys, _keyAttacks);
            _repaintAfterTap |= !_keyAttacks.IsSubsetOf(_replayKeys);
            _keyAttacks.Clear();
            Array.Clear(_newAttacks);
        }
        if (!_draggingPlayback)
        {
            SetPlaybackPosition(frame);
            UpdateElapsed(frame);
        }
    }

    private void ApplyVisualEvent(TakeEvent change, bool showAttacks = true)
    {
        if (change.Kind == TakeEventKind.KeyFace)
        {
            if (change.Down)
            {
                _replayKeys.Add(change.ScanCode);
                if (showAttacks) _keyAttacks.Add(change.ScanCode);
            }
            else _replayKeys.Remove(change.ScanCode);
            return;
        }
        if (change.Kind == TakeEventKind.KeypadTuning)
        {
            _replayKeypadSemitones = change.Semitones;
            return;
        }
        if (change.Kind == TakeEventKind.Octave)
        {
            _replayOctave = change.Octave;
            return;
        }

        int zone = (int)change.Zone;
        if (change.Kind == TakeEventKind.Instrument || change.Note.Kind == NoteCommandKind.ZoneNotesOff)
        {
            Array.Clear(_replayNotes, zone * 128, 128);
            Array.Clear(_newAttacks, zone * 128, 128);
        }
        else if (change.Note.Kind == NoteCommandKind.AllNotesOff)
        {
            Array.Clear(_replayNotes);
            Array.Clear(_newAttacks);
        }
        else
        {
            bool on = change.Note.Kind == NoteCommandKind.On;
            _replayNotes[zone, change.Note.MidiNote] = on;
            if (on && showAttacks) _newAttacks[zone, change.Note.MidiNote] = true;
        }
    }

    private void UpdateReplayKeyLabels()
    {
        int baseNote = 12 * (_replayOctave + 1);
        ComputerKeys.KeySignaturePitchClass = (_replayKeypadSemitones + 12) % 12;
        ComputerKeys.UpdateNotes(_replayOctave, offset => MidiLabel(baseNote + offset), _replayKeypadSemitones);
    }

    private void DrawPlaybackBoard(bool layout)
    {
        int baseNote = 12 * (_replayOctave + 1);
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
            bool sounding = visible && (_replayNotes[0, midi] || _replayNotes[1, midi]);
            // A complete tap can land between two UI ticks. Show its attack once.
            if (!sounding && visible && (_newAttacks[0, midi] || _newAttacks[1, midi]))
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
            SetLiveText(OctaveValue, _replayOctave.ToString());
        }
        if (changed)
        {
            int count = _soundingPitches.Count;
            SetLiveText(ActiveNotes, count == 0 ? " " : string.Join("  ·  ", _soundingPitches.Select(MidiLabel)));
            SetLiveText(NotesStatus, ActiveNoteCount(count));
        }
    }

    private void UpdateElapsed(long frame)
    {
        long seconds = frame / AudioFormat.SampleRate;
        if (seconds == _displayedSecond) return;
        _displayedSecond = seconds;
        RefreshTakeText();
    }

    private void SetIdleTakeStatus(UiMessage status)
    {
        _idleTakeStatus = status;
        SetLiveText(TakeStatus, status.Display);
    }

    private void RefreshTakeText()
    {
        if (!_playingTake && _recorder == null)
        {
            SetLiveText(TakeStatus, _idleTakeStatus.Display);
            return;
        }

        string elapsed = FormatTime(Math.Max(0, _displayedSecond) * AudioFormat.SampleRate);
        string text = _playingTake
            ? UiLanguage.Format(_pausedTake ? "Lang.PausedProgress" : "Lang.PlaybackProgress",
                elapsed, FormatTime(_take!.DurationFrames))
            : UiLanguage.Format("Lang.RecordingProgress", elapsed);
        SetLiveText(TakeStatus, text);
    }

    private static string FormatTime(long frame)
    {
        long seconds = frame / AudioFormat.SampleRate;
        return $"{seconds / 60}:{seconds % 60:00}";
    }
}

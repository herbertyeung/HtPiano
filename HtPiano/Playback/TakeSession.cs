namespace HtPiano;

internal enum TransportState { Idle, Recording, Playing, Paused, Practicing, PracticePaused }

/// <summary>Owned by the input thread. Only completed takes are shared with the audio worker.</summary>
internal sealed class TakeSession(Func<long>? inputFrame = null)
{
    private readonly Func<long> _inputFrame = inputFrame ?? AudioFormat.InputFrame;
    private TakeRecorder? _recorder;
    private long _startFrame;
    private long _practicePosition;

    public TransportState State { get; private set; }
    public bool IsIdle => State == TransportState.Idle;
    public bool IsRecording => State == TransportState.Recording;
    public bool IsPlaying => State is TransportState.Playing or TransportState.Paused;
    public bool IsPracticing => State is TransportState.Practicing or TransportState.PracticePaused;
    public bool IsPaused => State is TransportState.Paused or TransportState.PracticePaused;
    public long RecordingFrame => IsRecording ? _inputFrame() - _startFrame : 0;
    public PerformanceTake? Current { get; private set; }
    public bool NeedsSaving { get; private set; }

    public event Action? RecordingLimitReached;

    private bool CanReplace(bool discardUnsaved) => IsIdle && (!NeedsSaving || discardUnsaved);

    public bool TryLoad(PerformanceTake take, bool discardUnsaved = false)
    {
        ArgumentNullException.ThrowIfNull(take);
        if (!CanReplace(discardUnsaved)) return false;
        Current = take;
        NeedsSaving = false;
        return true;
    }

    public void MarkSaved(PerformanceTake take)
    {
        if (ReferenceEquals(Current, take)) NeedsSaving = false;
    }

    public bool TryStartRecording(Instrument main, Instrument right, int octave, int semitones,
        bool discardUnsaved = false)
    {
        if (!CanReplace(discardUnsaved)) return false;

        // Keep the previous take and its save status until a non-empty recording replaces it.
        _recorder = new TakeRecorder(main, right, octave, semitones);
        _startFrame = _inputFrame();
        State = TransportState.Recording;
        return true;
    }

    public PerformanceTake? FinishRecording()
    {
        if (_recorder == null) return null;
        PerformanceTake? finished = _recorder.Finish(RecordingFrame);
        _recorder = null;
        State = TransportState.Idle;
        if (finished != null)
        {
            Current = finished;
            NeedsSaving = true;
        }
        return finished;
    }

    public void Note(NoteCommand note, long inputFrame)
    {
        _recorder?.Note(inputFrame - _startFrame, note);
        CheckCapacity();
    }

    public void KeyFace(int scanCode, bool down, PlayingZone zone)
    {
        _recorder?.KeyFace(RecordingFrame, scanCode, down, zone);
        CheckCapacity();
    }

    public void SelectInstrument(PlayingZone zone, Instrument instrument, long inputFrame)
    {
        _recorder?.SelectInstrument(inputFrame - _startFrame, zone, instrument);
        CheckCapacity();
    }

    public void SetKeypadTuning(int semitones)
    {
        _recorder?.SetKeypadTuning(RecordingFrame, semitones);
        CheckCapacity();
    }

    public void SetOctave(int octave, int semitones)
    {
        if (_recorder == null) return;
        long frame = RecordingFrame;
        _recorder.SetOctave(frame, octave);
        if (!_recorder.IsFull) _recorder.SetKeypadTuning(frame, semitones);
        CheckCapacity();
    }

    private void CheckCapacity()
    {
        if (_recorder?.IsFull != true) return;
        FinishRecording();
        RecordingLimitReached?.Invoke();
    }

    public PerformanceTake? StartPlayback()
    {
        if (!IsIdle || Current == null) return null;
        State = TransportState.Playing;
        return Current;
    }

    // Practice only advances the guide. The audio worker stays available for live input.
    public PerformanceTake? StartPractice()
    {
        if (!IsIdle || Current == null) return null;
        _practicePosition = -2L * AudioFormat.SampleRate;
        _startFrame = _inputFrame();
        State = TransportState.Practicing;
        return Current;
    }

    public long PracticeFrame
    {
        get
        {
            if (!IsPracticing) return 0;
            if (IsPaused) return _practicePosition;
            long elapsed = _inputFrame() - _startFrame;
            long end = Current!.DurationFrames;
            return _practicePosition >= end - elapsed ? end : _practicePosition + elapsed;
        }
    }

    public void SeekPractice(long frame)
    {
        if (!IsPracticing) return;
        _practicePosition = Math.Clamp(frame, 0, Current!.DurationFrames);
        if (!IsPaused) _startFrame = _inputFrame();
    }

    public bool TogglePause()
    {
        if (IsPracticing)
        {
            if (IsPaused) _startFrame = _inputFrame();
            else _practicePosition = PracticeFrame;
            State = IsPaused ? TransportState.Practicing : TransportState.PracticePaused;
        }
        else if (IsPlaying) State = IsPaused ? TransportState.Playing : TransportState.Paused;
        return IsPaused;
    }

    public void StopPlayback()
    {
        if (IsPlaying || IsPracticing) State = TransportState.Idle;
    }
}

namespace HtPiano;

/// <summary>UI-thread cursor for the sounding notes and physical keys of one take.</summary>
internal sealed class ReplayState
{
    private const int CheckpointInterval = 512;
    private readonly IReadOnlyList<TakeEvent> _events;
    private PlaybackVoices _voices;
    private readonly List<Checkpoint> _checkpoints = [];
    private int _nextEvent;

    public ReplayState(PerformanceTake take)
    {
        _events = take.Events;
        Octave = take.InitialOctave;
        KeypadSemitones = take.InitialKeypadSemitones;
        SaveCheckpoint(0);
    }

    public int Octave { get; private set; }
    public int KeypadSemitones { get; private set; }
    public HashSet<int> Keys { get; } = [];
    public HashSet<int> KeyAttacks { get; } = [];

    public bool IsSounding(int midi) => _voices.IsSounding(midi);
    public bool WasAttacked(int midi) => _voices.WasAttacked(midi);

    public void ClearAttacks()
    {
        KeyAttacks.Clear();
        _voices.ClearAttacks();
    }

    public void Seek(long frame)
    {
        // Several checkpoints can share a frame. Resume after the last matching prefix.
        int low = 0, high = _checkpoints.Count;
        while (low + 1 < high)
        {
            int mid = (low + high) / 2;
            if (_checkpoints[mid].Frame <= frame) low = mid;
            else high = mid;
        }

        Checkpoint state = _checkpoints[low];
        _nextEvent = low * CheckpointInterval;
        Octave = state.Octave;
        KeypadSemitones = state.KeypadSemitones;
        _voices = state.Voices;
        Keys.Clear();
        Keys.UnionWith(state.Keys);
        ClearAttacks();
        Advance(frame, showAttacks: false);
    }

    public bool Advance(long frame) => Advance(frame, showAttacks: true);

    private bool Advance(long frame, bool showAttacks)
    {
        int first = _nextEvent;
        while (_nextEvent < _events.Count && _events[_nextEvent].Frame <= frame)
        {
            TakeEvent change = _events[_nextEvent++];
            Apply(change, showAttacks);
            if (_nextEvent == _checkpoints.Count * CheckpointInterval)
                SaveCheckpoint(change.Frame);
        }
        return _nextEvent != first;
    }

    private void Apply(TakeEvent change, bool showAttacks)
    {
        switch (change.Kind)
        {
            case TakeEventKind.KeyFace:
                if (change.Down)
                {
                    Keys.Add(change.ScanCode);
                    if (showAttacks) KeyAttacks.Add(change.ScanCode);
                }
                else Keys.Remove(change.ScanCode);
                return;
            case TakeEventKind.KeypadTuning:
                KeypadSemitones = change.Semitones;
                return;
            case TakeEventKind.Octave:
                Octave = change.Octave;
                return;
            default:
                _voices.Apply(change, showAttacks);
                return;
        }
    }

    // Short attacks belong to a single repaint and must never be replayed on seek.
    private void SaveCheckpoint(long frame) =>
        _checkpoints.Add(new Checkpoint(frame, Octave, KeypadSemitones, _voices, Keys.ToArray()));

    private readonly record struct Checkpoint(long Frame, int Octave, int KeypadSemitones, PlaybackVoices Voices, int[] Keys);
}

namespace HtPiano;

// A zero scan code is a piano-only note with no recorded computer key.
internal readonly record struct PracticeCue(long Start, long End, PlayingZone Zone, int ScanCode, int MidiNote);

/// <summary>Finger positions and piano notes on the take's original frame clock.</summary>
internal sealed class PracticeGuide
{
    private const int NotesPerZone = 128;
    private const int KeyFaceTolerance = AudioFormat.SampleRate * 16 / 1000;
    private readonly List<PracticeCue> _cues = [];
    private readonly List<(long Frame, int Octave, int Semitones)> _tuning = [];
    private readonly long[] _latestEnds;

    public PracticeGuide(PerformanceTake take)
    {
        BuildCues(take);
        _latestEnds = new long[_cues.Count];
        if (_cues.Count > 0) IndexEnds(0, _cues.Count);
    }

    public (int Octave, int Semitones) TuningAt(long frame)
    {
        int low = 0, high = _tuning.Count;
        while (low + 1 < high)
        {
            int mid = (low + high) / 2;
            if (_tuning[mid].Frame <= frame) low = mid;
            else high = mid;
        }
        return (_tuning[low].Octave, _tuning[low].Semitones);
    }

    /// <summary>Replace the contents with cues touching [from, to], in press order.</summary>
    public void Query(long from, long to, List<PracticeCue> destination)
    {
        destination.Clear();
        if (from <= to) Collect(0, _cues.Count, from, to, destination);
    }

    // A held key can span thousands of later taps. Store each sorted range's latest
    // release at its midpoint so a seek can skip entire ranges of finished cues.
    private long IndexEnds(int first, int limit)
    {
        int mid = (first + limit) / 2;
        long latest = _cues[mid].End;
        if (first < mid) latest = Math.Max(latest, IndexEnds(first, mid));
        if (mid + 1 < limit) latest = Math.Max(latest, IndexEnds(mid + 1, limit));
        return _latestEnds[mid] = latest;
    }

    private void Collect(int first, int limit, long from, long to, List<PracticeCue> destination)
    {
        if (first >= limit || _cues[first].Start > to) return;
        int mid = (first + limit) / 2;
        if (_latestEnds[mid] < from) return;

        Collect(first, mid, from, to, destination);
        PracticeCue cue = _cues[mid];
        if (cue.Start > to) return;
        if (cue.End >= from) destination.Add(cue);
        Collect(mid + 1, limit, from, to, destination);
    }

    private void BuildCues(PerformanceTake take)
    {
        int octave = take.InitialOctave;
        int recordedShift = take.InitialKeypadSemitones;
        var tuning = new KeypadTuning();
        UpdateTuning(0);
        var pressed = new Dictionary<(PlayingZone, int), int>();
        var owners = new int[2 * NotesPerZone];
        var fallback = new int[2 * NotesPerZone];
        Array.Fill(fallback, -1);
        var instruments = new Instrument[2];

        foreach (TakeEvent change in take.Events)
        {
            int zone = (int)change.Zone;
            switch (change.Kind)
            {
                case TakeEventKind.Octave:
                    octave = change.Octave;
                    UpdateTuning(change.Frame);
                    break;
                case TakeEventKind.KeypadTuning:
                    recordedShift = change.Semitones;
                    UpdateTuning(change.Frame);
                    break;
                case TakeEventKind.KeyFace:
                    KeyFace(change);
                    break;
                case TakeEventKind.Instrument:
                    if (instruments[zone] != change.Instrument)
                    {
                        EndZone(zone, change.Frame);
                        instruments[zone] = change.Instrument;
                    }
                    break;
                case TakeEventKind.Note:
                    Note(change.Note, change.Frame);
                    break;
            }
        }
        _cues.RemoveAll(static cue => cue.End < 0);

        void UpdateTuning(long frame)
        {
            // A high octave may temporarily move the recorded shift down a register.
            tuning.Restore(recordedShift, octave);
            _tuning.Add((frame, octave, tuning.Semitones));
        }

        void KeyFace(TakeEvent change)
        {
            var key = (change.Zone, change.ScanCode);
            int first = (int)change.Zone * NotesPerZone;
            if (!change.Down)
            {
                if (!pressed.Remove(key, out int index)) return;
                PracticeCue held = _cues[index];
                _cues[index] = held with { End = change.Frame };
                owners[first + held.MidiNote]--;
                return;
            }

            int? offset = ResolveOffset(take.ClassicKeys, change.ScanCode, tuning.Semitones);
            if (offset == null) return;
            int midi = 12 * (octave + 1) + offset.Value;
            if (midi is < 0 or >= NotesPerZone || !pressed.TryAdd(key, _cues.Count)) return;

            // Pair a note and its key face within one UI tick. An earlier mouse
            // attack on the same pitch remains visible until the key takes over.
            int pitch = first + midi;
            int pending = fallback[pitch];
            if (pending >= 0)
            {
                bool samePress = change.Frame - _cues[pending].Start <= KeyFaceTolerance;
                EndNote(pitch, samePress ? -1 : change.Frame);
            }
            owners[pitch]++;
            _cues.Add(new(change.Frame, take.DurationFrames, change.Zone, change.ScanCode, midi));
        }

        void Note(NoteCommand note, long frame)
        {
            int zone = (int)note.Zone;
            if (note.Kind == NoteCommandKind.AllNotesOff)
            {
                EndZone(0, frame);
                EndZone(1, frame);
                return;
            }
            if (note.Kind == NoteCommandKind.ZoneNotesOff)
            {
                EndZone(zone, frame);
                return;
            }

            int pitch = zone * NotesPerZone + note.MidiNote;
            EndNote(pitch, frame);
            if (note.Kind == NoteCommandKind.On && owners[pitch] == 0)
            {
                fallback[pitch] = _cues.Count;
                _cues.Add(new(frame, take.DurationFrames, note.Zone, 0, note.MidiNote));
            }
        }

        void EndZone(int zone, long frame)
        {
            int first = zone * NotesPerZone;
            for (int i = first; i < first + NotesPerZone; i++) EndNote(i, frame);
        }

        void EndNote(int pitch, long frame)
        {
            int index = fallback[pitch];
            if (index < 0) return;
            _cues[index] = _cues[index] with { End = frame };
            fallback[pitch] = -1;
        }
    }

    private static int? ResolveOffset(IReadOnlyList<int>? classicKeys, int scanCode, int semitones)
    {
        if (MultiRowKeyboard.ClassicOffset(classicKeys, scanCode) is int customOffset) return customOffset;

        return MultiRowKeyboard.FindOffset(scanCode) is int offset
            ? MultiRowKeyboard.ResolveOffset(scanCode, offset, semitones) : null;
    }
}

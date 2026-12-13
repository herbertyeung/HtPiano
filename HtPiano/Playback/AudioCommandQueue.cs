namespace HtPiano;

internal enum ChangeKind { Note, Instrument, Metronome }

internal readonly record struct AudioChange(ChangeKind Kind, NoteCommand Note = default,
    PlayingZone Zone = default, Instrument Instrument = default, bool MetroEnabled = false, int Bpm = 120,
    long InputFrame = 0);

/// <summary>Live commands and desired settings. The caller holds the player's transport lock.</summary>
internal sealed class AudioCommandQueue
{
    public const int Capacity = 512;
    private const int NotesPerZone = 128;
    private readonly AudioChange[] _pending = new AudioChange[Capacity];
    private readonly byte[] _desiredVelocities = new byte[2 * NotesPerZone];
    private readonly Instrument[] _instruments = new Instrument[2];
    private bool _metronome;
    private int _bpm = 120;
    private int _count;

    public bool RequiresReset { get; private set; }

    public void Reset()
    {
        Array.Clear(_desiredVelocities);
        RebuildFromState();
    }

    public void Send(NoteCommand command, long inputFrame)
    {
        if (command.Kind == NoteCommandKind.AllNotesOff)
        {
            Reset();
            return;
        }

        if (command.Kind == NoteCommandKind.ZoneNotesOff)
            ClearZone(command.Zone);
        else
            _desiredVelocities[(int)command.Zone * NotesPerZone + command.MidiNote] =
                command.Kind == NoteCommandKind.On ? command.Velocity : (byte)0;

        Enqueue(new AudioChange(ChangeKind.Note, Note: command, InputFrame: inputFrame));
    }

    public bool SelectInstrument(PlayingZone zone, Instrument instrument, long inputFrame)
    {
        if (_instruments[(int)zone] == instrument) return false;
        _instruments[(int)zone] = instrument;
        ClearZone(zone);
        Enqueue(new AudioChange(ChangeKind.Instrument, Zone: zone, Instrument: instrument, InputFrame: inputFrame));
        return true;
    }

    public bool ConfigureMetronome(bool enabled, int bpm)
    {
        if (_metronome == enabled && _bpm == bpm) return false;
        _metronome = enabled;
        _bpm = bpm;
        Enqueue(new AudioChange(ChangeKind.Metronome, MetroEnabled: enabled, Bpm: bpm));
        return true;
    }

    public int Drain(Span<AudioChange> destination, out bool reset)
    {
        int count = _count;
        _pending.AsSpan(0, count).CopyTo(destination);
        reset = RequiresReset;
        _count = 0;
        RequiresReset = false;
        return count;
    }

    private void ClearZone(PlayingZone zone) =>
        Array.Clear(_desiredVelocities, (int)zone * NotesPerZone, NotesPerZone);

    private void Enqueue(AudioChange change)
    {
        // The desired state already includes the command that overflowed the queue.
        if (_count == Capacity) RebuildFromState();
        else _pending[_count++] = change;
    }

    private void RebuildFromState()
    {
        // Capture the boundary now. Waiting until Drain would lose a subsequent short on/off pair.
        RequiresReset = true;
        _count = 0;
        for (int zone = 0; zone < _instruments.Length; zone++)
            _pending[_count++] = new AudioChange(ChangeKind.Instrument,
                Zone: (PlayingZone)zone, Instrument: _instruments[zone]);

        _pending[_count++] = new AudioChange(ChangeKind.Metronome, MetroEnabled: _metronome, Bpm: _bpm);
        for (int note = 0; note < _desiredVelocities.Length; note++)
        {
            byte velocity = _desiredVelocities[note];
            if (velocity == 0) continue;
            _pending[_count++] = new AudioChange(ChangeKind.Note, new NoteCommand(
                NoteCommandKind.On, note % NotesPerZone, (PlayingZone)(note / NotesPerZone), velocity));
        }
    }
}

namespace HtPiano.Tests;

internal static class AudioCommandQueueTests
{
    private static readonly NoteCommand On = new(NoteCommandKind.On, 60, PlayingZone.Main, 78);
    private static readonly NoteCommand Off = new(NoteCommandKind.Off, 60);

    internal static void Run()
    {
        ResetPreservesFollowingTap();
        ReturningToLiveRestoresSettingsBeforeNewCommands();
        OverflowRestoresHeldNotesAndKeepsLaterEvents();
    }

    private static void ResetPreservesFollowingTap()
    {
        var queue = new AudioCommandQueue();
        var pending = new AudioChange[AudioCommandQueue.Capacity];
        queue.Send(On with { MidiNote = 64 }, 100);
        queue.Send(new NoteCommand(NoteCommandKind.AllNotesOff), 200);
        queue.Send(On, 240);
        queue.Send(Off, 336);

        TestAssert.True(queue.RequiresReset);
        TestAssert.Equal(5, queue.Drain(pending, out bool reset));
        TestAssert.True(reset);
        TestAssert.Equal(new AudioChange(ChangeKind.Note, On, InputFrame: 240), pending[3]);
        TestAssert.Equal(new AudioChange(ChangeKind.Note, Off, InputFrame: 336), pending[4]);
        TestAssert.True(!queue.RequiresReset);
        TestAssert.Equal(0, queue.Drain(pending, out reset));
        TestAssert.True(!reset);
    }

    private static void ReturningToLiveRestoresSettingsBeforeNewCommands()
    {
        var queue = new AudioCommandQueue();
        var pending = new AudioChange[AudioCommandQueue.Capacity];
        queue.Send(On, 100);
        queue.Reset();
        queue.SelectInstrument(PlayingZone.Right, Instrument.Marimba, 200);
        queue.ConfigureMetronome(true, 96);
        queue.Reset();
        queue.Send(On, 300);
        queue.SelectInstrument(PlayingZone.Main, Instrument.Harpsichord, 400);
        queue.Send(Off, 500);

        TestAssert.Equal(6, queue.Drain(pending, out bool reset));
        TestAssert.True(reset);
        TestAssert.Equal(new AudioChange(ChangeKind.Instrument, Instrument: Instrument.YamahaC5), pending[0]);
        TestAssert.Equal(new AudioChange(ChangeKind.Instrument, Zone: PlayingZone.Right,
            Instrument: Instrument.Marimba), pending[1]);
        TestAssert.Equal(new AudioChange(ChangeKind.Metronome, MetroEnabled: true, Bpm: 96), pending[2]);
        TestAssert.Equal(new AudioChange(ChangeKind.Note, On, InputFrame: 300), pending[3]);
        TestAssert.Equal(new AudioChange(ChangeKind.Instrument, Instrument: Instrument.Harpsichord,
            InputFrame: 400), pending[4]);
        TestAssert.Equal(new AudioChange(ChangeKind.Note, Off, InputFrame: 500), pending[5]);
        TestAssert.True(!queue.ConfigureMetronome(true, 96));
        TestAssert.True(!queue.SelectInstrument(PlayingZone.Right, Instrument.Marimba, 600));
        TestAssert.Equal(0, queue.Drain(pending, out reset));
    }

    private static void OverflowRestoresHeldNotesAndKeepsLaterEvents()
    {
        var queue = new AudioCommandQueue();
        var pending = new AudioChange[AudioCommandQueue.Capacity];
        queue.Send(On with { MidiNote = 59 }, 0);
        queue.Send(On with { Zone = PlayingZone.Right }, 1);
        queue.Send(new NoteCommand(NoteCommandKind.ZoneNotesOff, Zone: PlayingZone.Right), 2);
        queue.SelectInstrument(PlayingZone.Main, Instrument.Harpsichord, 3);
        var held = On with { MidiNote = 65 };
        queue.Send(held, 4);
        for (int i = 5; i < AudioCommandQueue.Capacity; i++) queue.Send(Off, i);
        TestAssert.True(!queue.RequiresReset);
        var overflow = On with { Zone = PlayingZone.Right, MidiNote = 127, Velocity = 114 };
        queue.Send(overflow, AudioCommandQueue.Capacity);
        TestAssert.True(queue.RequiresReset);
        queue.Send(On, 1000);
        queue.Send(Off, 1096);

        TestAssert.Equal(7, queue.Drain(pending, out bool reset));
        TestAssert.True(reset);
        TestAssert.Equal(new AudioChange(ChangeKind.Instrument, Instrument: Instrument.Harpsichord), pending[0]);
        TestAssert.Equal(new AudioChange(ChangeKind.Note, held), pending[3]);
        TestAssert.Equal(new AudioChange(ChangeKind.Note, overflow), pending[4]);
        TestAssert.Equal(new AudioChange(ChangeKind.Note, On, InputFrame: 1000), pending[5]);
        TestAssert.Equal(new AudioChange(ChangeKind.Note, Off, InputFrame: 1096), pending[6]);
    }
}

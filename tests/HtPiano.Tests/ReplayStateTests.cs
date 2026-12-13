namespace HtPiano.Tests;

internal static class ReplayStateTests
{
    internal static void Run()
    {
        ShortTapsLastOneRepaint();
        ZoneChangesLeaveTheOtherHandAlone();
        RepeatedInstrumentKeepsHeldNotes();
        SeekRestoresTheEndOfTheTargetFrame();
    }

    private static void ShortTapsLastOneRepaint()
    {
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 4);
        recorder.Note(10, new NoteCommand(NoteCommandKind.On, 60));
        recorder.KeyFace(10, 0x10, true, PlayingZone.Main);
        recorder.KeyFace(10, 0x10, false, PlayingZone.Main);
        recorder.Note(10, new NoteCommand(NoteCommandKind.Off, 60));
        var state = new ReplayState(recorder.Finish(20)!);

        TestAssert.True(state.Advance(0));
        TestAssert.True(!state.Advance(9));
        TestAssert.True(state.Advance(10));
        TestAssert.True(!state.IsSounding(60) && state.WasAttacked(60));
        TestAssert.True(state.Keys.Count == 0 && state.KeyAttacks.Contains(0x10));
        state.ClearAttacks();
        TestAssert.True(!state.Advance(10));
        TestAssert.True(!state.WasAttacked(60) && state.KeyAttacks.Count == 0);
    }

    private static void ZoneChangesLeaveTheOtherHandAlone()
    {
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 4);
        recorder.Note(1, new NoteCommand(NoteCommandKind.On, 60));
        recorder.Note(1, new NoteCommand(NoteCommandKind.On, 64));
        recorder.Note(1, new NoteCommand(NoteCommandKind.On, 60, PlayingZone.Right));
        recorder.SelectInstrument(2, PlayingZone.Main, Instrument.Harpsichord);
        recorder.Note(3, new NoteCommand(NoteCommandKind.ZoneNotesOff, Zone: PlayingZone.Right));
        recorder.Note(4, new NoteCommand(NoteCommandKind.On, 67));
        recorder.Note(4, new NoteCommand(NoteCommandKind.AllNotesOff));
        recorder.Note(4, new NoteCommand(NoteCommandKind.On, 69));
        var state = new ReplayState(recorder.Finish(5)!);

        state.Advance(2);
        TestAssert.True(state.IsSounding(60) && state.WasAttacked(60));
        TestAssert.True(!state.IsSounding(64) && !state.WasAttacked(64));
        state.Advance(3);
        TestAssert.True(!state.IsSounding(60) && !state.WasAttacked(60));
        state.Advance(4);
        TestAssert.True(!state.IsSounding(67) && !state.WasAttacked(67));
        TestAssert.True(state.IsSounding(69) && state.WasAttacked(69));
    }

    private static void RepeatedInstrumentKeepsHeldNotes()
    {
        var note = new TakeEvent(5, TakeEventKind.Note, new NoteCommand(NoteCommandKind.On, 64, PlayingZone.Right));
        TestAssert.Equal(PlayingZone.Right, note.Zone);
        var instrument = new TakeEvent(0, TakeEventKind.Instrument, TargetZone: PlayingZone.Right,
            Instrument: Instrument.Marimba);
        var state = new ReplayState(new PerformanceTake([new(0, TakeEventKind.Instrument), instrument, note,
            instrument with { Frame = 10 }], 100, 4, 0, null));
        state.Seek(10);
        TestAssert.True(state.IsSounding(64));
    }

    private static void SeekRestoresTheEndOfTheTargetFrame()
    {
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 3, -1);
        recorder.Note(10, new NoteCommand(NoteCommandKind.On, 60));
        recorder.KeyFace(10, 0x10, true, PlayingZone.Main);
        recorder.SetOctave(10, 4);
        recorder.SetOctave(10, 5);
        recorder.SetKeypadTuning(10, 2);
        // Several checkpoints fall in the middle of a single frame, with the keypad key down.
        for (int i = 0; i < 1000; i++)
        {
            recorder.KeyFace(20, 0x4F, true, PlayingZone.Right);
            recorder.KeyFace(20, 0x4F, false, PlayingZone.Right);
        }
        recorder.Note(20, new NoteCommand(NoteCommandKind.On, 72, PlayingZone.Right));
        recorder.KeyFace(30, 0x10, false, PlayingZone.Main);
        recorder.Note(30, new NoteCommand(NoteCommandKind.AllNotesOff));
        var state = new ReplayState(recorder.Finish(1L << 46)!);

        state.Advance(20);
        TestAssert.True(state.KeyAttacks.Contains(0x4F) && state.WasAttacked(72));
        state.Seek(1L << 45);
        TestAssert.True(!state.IsSounding(60) && !state.IsSounding(72) && state.Keys.Count == 0);
        TestAssert.True(!state.WasAttacked(72) && state.KeyAttacks.Count == 0);
        state.Seek(9);
        TestAssert.Equal(3, state.Octave);
        TestAssert.Equal(-1, state.KeypadSemitones);
        state.Seek(19);
        TestAssert.True(state.IsSounding(60) && !state.IsSounding(72));
        state.Seek(20);
        TestAssert.Equal(5, state.Octave);
        TestAssert.Equal(2, state.KeypadSemitones);
        TestAssert.True(state.Keys.SetEquals([0x10]) && state.KeyAttacks.Count == 0);
        TestAssert.True(state.IsSounding(60) && state.IsSounding(72) && !state.WasAttacked(72));
        TestAssert.True(!state.Advance(20));
        TestAssert.True(state.Advance(30) && state.Keys.Count == 0 && !state.IsSounding(60));
    }
}

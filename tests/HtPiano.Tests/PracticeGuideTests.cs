namespace HtPiano.Tests;

internal static class PracticeGuideTests
{
    internal static void Run()
    {
        PhysicalKeysFollowFingersThroughSustain();
        ChangingVoicesPreservesFingering();
        KeepMouseAttackBeforeKeyboardTakeover();
        ResolvePitchesAtPressTime();
        RestoreRecordedShiftAfterHighOctave();
        UseRecordedClassicBindings();
        PreservePianoOnlyNotes();
        SeekAcrossLongHoldsAndShortTaps();
    }

    private static void PhysicalKeysFollowFingersThroughSustain()
    {
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 4);
        long frame = 10;
        var input = new PianoInput(note => recorder.Note(frame, note));
        input.KeyFaceChanged += (scan, down, zone) => recorder.KeyFace(frame + 1, scan, down, zone);
        var q = new InputSource(InputKind.Keyboard, 0x10);
        var k = new InputSource(InputKind.Keyboard, 0x25);
        var pad = new InputSource(InputKind.Keyboard, 0x4F, PlayingZone.Right);
        input.SustainDown();
        input.Press(q, 0);
        frame = 20;
        input.Press(k, 0);
        frame = 30;
        input.Press(pad, 0);
        frame = 40;
        input.Release(q);
        frame = 50;
        input.Release(k);
        frame = 60;
        input.Press(q, 0, accent: true);
        frame = 70;
        input.Release(q);
        frame = 80;
        input.Release(pad);
        frame = 100;
        input.SustainUp();

        var guide = new PracticeGuide(recorder.Finish(110)!);
        List<PracticeCue> cues = [];
        guide.Query(0, 110, cues);
        TestAssert.True(cues.SequenceEqual([
            new PracticeCue(11, 41, PlayingZone.Main, 0x10, 60),
            new PracticeCue(21, 51, PlayingZone.Main, 0x25, 60),
            new PracticeCue(31, 81, PlayingZone.Right, 0x4F, 60),
            new PracticeCue(61, 71, PlayingZone.Main, 0x10, 60)]));
        guide.Query(82, 100, cues);
        TestAssert.Equal(0, cues.Count);
    }

    private static void KeepMouseAttackBeforeKeyboardTakeover()
    {
        const int tick = AudioFormat.SampleRate * 16 / 1000;
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 4);
        long frame = 0;
        var input = new PianoInput(note => recorder.Note(frame, note));
        input.KeyFaceChanged += (scan, down, zone) => recorder.KeyFace(frame, scan, down, zone);
        var mouse = new InputSource(InputKind.Mouse);
        var q = new InputSource(InputKind.Keyboard, 0x10);
        input.Press(mouse, 0);
        frame = tick + 1;
        input.Press(q, 0);
        frame = 2 * tick;
        input.Release(mouse);
        frame = 3 * tick;
        input.Release(q);

        // A normal press can report its key face as late as the next UI tick.
        recorder.Note(4 * tick, new NoteCommand(NoteCommandKind.On, 60));
        recorder.KeyFace(5 * tick, 0x10, true, PlayingZone.Main);
        var guide = new PracticeGuide(recorder.Finish(6 * tick)!);
        List<PracticeCue> cues = [];
        guide.Query(0, 6 * tick, cues);
        TestAssert.True(cues.SequenceEqual([
            new PracticeCue(0, tick + 1, PlayingZone.Main, 0, 60),
            new PracticeCue(tick + 1, 3 * tick, PlayingZone.Main, 0x10, 60),
            new PracticeCue(5 * tick, 6 * tick, PlayingZone.Main, 0x10, 60)]));
    }

    private static void ChangingVoicesPreservesFingering()
    {
        static List<PracticeCue> Capture(Instrument main, Instrument right)
        {
            var recorder = new TakeRecorder(main, right, 4);
            recorder.Note(1, new NoteCommand(NoteCommandKind.On, 60));
            recorder.KeyFace(1, 0x10, true, PlayingZone.Main);
            recorder.SelectInstrument(50, PlayingZone.Main, Instrument.Marimba);
            recorder.KeyFace(100, 0x10, false, PlayingZone.Main);
            recorder.Note(100, new NoteCommand(NoteCommandKind.Off, 60));
            recorder.Note(150, new NoteCommand(NoteCommandKind.On, 60, PlayingZone.Right));
            recorder.KeyFace(150, 0x4F, true, PlayingZone.Right);
            recorder.SelectInstrument(170, PlayingZone.Right, Instrument.Marimba);
            recorder.KeyFace(190, 0x4F, false, PlayingZone.Right);
            recorder.Note(190, new NoteCommand(NoteCommandKind.Off, 60, PlayingZone.Right));
            var result = new List<PracticeCue>();
            new PracticeGuide(recorder.Finish(200)!).Query(0, 200, result);
            return result;
        }

        PracticeCue[] expected = [
            new(1, 100, PlayingZone.Main, 0x10, 60),
            new(150, 190, PlayingZone.Right, 0x4F, 60)];
        TestAssert.True(expected.SequenceEqual(Capture(Instrument.Marimba, Instrument.Marimba)));
        TestAssert.True(expected.SequenceEqual(Capture(Instrument.Harpsichord, Instrument.YamahaC5)));
    }

    private static void ResolvePitchesAtPressTime()
    {
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 4, 5);
        recorder.Note(10, new NoteCommand(NoteCommandKind.On, 65, PlayingZone.Right));
        recorder.KeyFace(10, 0x4F, true, PlayingZone.Right);
        recorder.SetKeypadTuning(15, -3);
        recorder.Note(20, new NoteCommand(NoteCommandKind.Off, 65, PlayingZone.Right));
        recorder.KeyFace(20, 0x4F, false, PlayingZone.Right);
        recorder.SelectInstrument(22, PlayingZone.Right, Instrument.Harpsichord);
        recorder.Note(23, new NoteCommand(NoteCommandKind.On, 57, PlayingZone.Right));
        recorder.KeyFace(23, 0x4F, true, PlayingZone.Right);
        recorder.KeyFace(24, 0x4F, false, PlayingZone.Right);
        recorder.Note(24, new NoteCommand(NoteCommandKind.AllNotesOff));
        recorder.SetOctave(30, 5);
        recorder.SetKeypadTuning(30, 2);
        recorder.KeyFace(31, 0x4F, true, PlayingZone.Right);
        recorder.Note(31, new NoteCommand(NoteCommandKind.On, 74, PlayingZone.Right));
        recorder.Note(32, new NoteCommand(NoteCommandKind.On, 60, PlayingZone.Right));
        recorder.KeyFace(32, 0x14B, true, PlayingZone.Right);

        var guide = new PracticeGuide(recorder.Finish(40)!);
        TestAssert.Equal((5, 2), guide.TuningAt(30));
        TestAssert.Equal((4, -3), guide.TuningAt(29));
        TestAssert.Equal((4, 5), guide.TuningAt(0));
        List<PracticeCue> cues = [];
        guide.Query(0, 40, cues);
        TestAssert.True(cues.SequenceEqual([
            new PracticeCue(10, 20, PlayingZone.Right, 0x4F, 65),
            new PracticeCue(23, 24, PlayingZone.Right, 0x4F, 57),
            new PracticeCue(31, 40, PlayingZone.Right, 0x4F, 74),
            new PracticeCue(32, 40, PlayingZone.Right, 0x14B, 60)]));
    }

    private static void RestoreRecordedShiftAfterHighOctave()
    {
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 7, 12);
        const int minus = 0x4A;
        recorder.Note(1, new NoteCommand(NoteCommandKind.On, 119, PlayingZone.Right));
        recorder.KeyFace(1, minus, true, PlayingZone.Right);
        recorder.KeyFace(2, minus, false, PlayingZone.Right);
        recorder.Note(2, new NoteCommand(NoteCommandKind.Off, 119, PlayingZone.Right));
        recorder.SetOctave(3, 4);
        recorder.Note(4, new NoteCommand(NoteCommandKind.On, 95, PlayingZone.Right));
        recorder.KeyFace(4, minus, true, PlayingZone.Right);
        recorder.KeyFace(5, minus, false, PlayingZone.Right);
        recorder.Note(5, new NoteCommand(NoteCommandKind.Off, 95, PlayingZone.Right));
        recorder.SetOctave(6, 7);
        recorder.SetKeypadTuning(6, 9);
        recorder.SetOctave(7, 4);

        var guide = new PracticeGuide(recorder.Finish(8)!);
        TestAssert.Equal((7, 0), guide.TuningAt(0));
        TestAssert.Equal((4, 12), guide.TuningAt(3));
        TestAssert.Equal((7, -3), guide.TuningAt(6));
        TestAssert.Equal((4, 9), guide.TuningAt(7));
        List<PracticeCue> cues = [];
        guide.Query(0, 8, cues);
        TestAssert.True(cues.SequenceEqual([
            new PracticeCue(1, 2, PlayingZone.Right, minus, 119),
            new PracticeCue(4, 5, PlayingZone.Right, minus, 95)]));
    }

    private static void UseRecordedClassicBindings()
    {
        int[] keys = [0x1E, 0x10, 0x1F, 0x11, 0x20, 0x21, 0x13, 0x22, 0x14, 0x23, 0x15, 0x24, 0x25];
        var recorder = new TakeRecorder(Instrument.Harpsichord, Instrument.Marimba, 4, 3, keys);
        recorder.Note(1, new NoteCommand(NoteCommandKind.On, 61));
        recorder.KeyFace(1, 0x10, true, PlayingZone.Main);
        recorder.Note(1, new NoteCommand(NoteCommandKind.On, 63, PlayingZone.Right));
        recorder.KeyFace(1, 0x4F, true, PlayingZone.Right);
        var guide = new PracticeGuide(recorder.Finish(2)!);
        List<PracticeCue> cues = [];
        guide.Query(0, 2, cues);
        TestAssert.Equal(2, cues.Count);
        TestAssert.Equal(new PracticeCue(1, 2, PlayingZone.Main, 0x10, 61), cues[0]);
        TestAssert.Equal(new PracticeCue(1, 2, PlayingZone.Right, 0x4F, 63), cues[1]);
    }

    private static void PreservePianoOnlyNotes()
    {
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 4);
        recorder.Note(1, new NoteCommand(NoteCommandKind.On, 60));
        recorder.Note(1, new NoteCommand(NoteCommandKind.On, 60, PlayingZone.Right));
        recorder.KeyFace(1, 0x4F, true, PlayingZone.Right);
        recorder.KeyFace(2, 0x4F, false, PlayingZone.Right);
        recorder.Note(3, new NoteCommand(NoteCommandKind.On, 60));
        recorder.Note(4, new NoteCommand(NoteCommandKind.On, 68, PlayingZone.Right));
        recorder.Note(5, new NoteCommand(NoteCommandKind.ZoneNotesOff, Zone: PlayingZone.Right));
        recorder.SelectInstrument(6, PlayingZone.Main, Instrument.Marimba);
        recorder.Note(7, new NoteCommand(NoteCommandKind.On, 63));
        recorder.Note(8, new NoteCommand(NoteCommandKind.AllNotesOff));
        var guide = new PracticeGuide(recorder.Finish(9)!);
        List<PracticeCue> cues = [];
        guide.Query(0, 9, cues);
        TestAssert.True(cues.SequenceEqual([
            new PracticeCue(1, 3, PlayingZone.Main, 0, 60),
            new PracticeCue(1, 2, PlayingZone.Right, 0x4F, 60),
            new PracticeCue(3, 6, PlayingZone.Main, 0, 60),
            new PracticeCue(4, 5, PlayingZone.Right, 0, 68),
            new PracticeCue(7, 8, PlayingZone.Main, 0, 63)]));
    }

    private static void SeekAcrossLongHoldsAndShortTaps()
    {
        const long start = 1L << 45;
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 4);
        recorder.Note(1, new NoteCommand(NoteCommandKind.On, 60));
        for (int i = 0; i < 4_096; i++)
        {
            recorder.Note(start + i, new NoteCommand(NoteCommandKind.On, 61));
            recorder.Note(start + i, new NoteCommand(NoteCommandKind.Off, 61));
        }
        long end = start + 5_000;
        var guide = new PracticeGuide(recorder.Finish(end)!);
        List<PracticeCue> cues = [];
        guide.Query(start + 4095, start + 4095, cues);
        TestAssert.Equal(2, cues.Count);
        TestAssert.Equal(new PracticeCue(1, end, PlayingZone.Main, 0, 60), cues[0]);
        TestAssert.Equal(new PracticeCue(start + 4095, start + 4095, PlayingZone.Main, 0, 61), cues[1]);
        guide.Query(start, start + 1, cues);
        TestAssert.Equal(3, cues.Count);
        guide.Query(-1, 0, cues);
        TestAssert.Equal(0, cues.Count);
        guide.Query(end, end, cues);
        TestAssert.Equal(1, cues.Count);
        guide.Query(end + 1, long.MaxValue, cues);
        TestAssert.Equal(0, cues.Count);
    }
}

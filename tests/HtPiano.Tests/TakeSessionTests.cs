namespace HtPiano.Tests;

internal static class TakeSessionTests
{
    internal static void Run()
    {
        PlaybackAndRecordingAreExclusive();
        PracticeUsesInputClock();
        PracticeIsExclusive();
        ProtectUnsavedTake();
        TimestampEventsFromInput();
        StopOnceAtCapacity();
    }

    private static bool Record(TakeSession session, bool discardUnsaved = false) =>
        session.TryStartRecording(Instrument.YamahaC5, Instrument.Marimba, 4, 0, discardUnsaved);

    private static void PlaybackAndRecordingAreExclusive()
    {
        var session = new TakeSession(() => 0);
        TestAssert.True(session.StartPlayback() == null);
        TestAssert.True(Record(session));
        TestAssert.True(!Record(session));
        session.StopPlayback();
        TestAssert.True(session.IsRecording);
        session.Note(new NoteCommand(NoteCommandKind.On, 60), 0);
        PerformanceTake take = session.FinishRecording()!;

        TestAssert.Equal(take, session.StartPlayback());
        TestAssert.Equal(TransportState.Playing, session.State);
        TestAssert.True(session.TogglePause());
        TestAssert.True(session.IsPlaying && session.IsPaused);
        TestAssert.True(!Record(session, discardUnsaved: true));
        TestAssert.True(!session.TryLoad(take, discardUnsaved: true));
        TestAssert.True(!session.TogglePause());
        TestAssert.Equal(TransportState.Playing, session.State);
        session.TogglePause();
        session.StopPlayback();
        TestAssert.True(session.IsIdle && !session.IsPaused && session.NeedsSaving);
    }

    private static void PracticeUsesInputClock()
    {
        const long second = AudioFormat.SampleRate;
        long frame = 100;
        var session = new TakeSession(() => frame);
        TestAssert.True(Record(session));
        session.Note(new NoteCommand(NoteCommandKind.On, 60), frame);
        session.Note(new NoteCommand(NoteCommandKind.Off, 60), frame + second);
        frame += 3 * second;
        PerformanceTake take = session.FinishRecording()!;

        TestAssert.Equal(take, session.StartPractice());
        TestAssert.Equal(-2 * second, session.PracticeFrame);
        frame += second;
        TestAssert.True(session.TogglePause());
        frame += 10 * second;
        TestAssert.Equal(-second, session.PracticeFrame);
        TestAssert.True(!session.TogglePause());
        frame += second;
        TestAssert.Equal(0L, session.PracticeFrame);

        session.SeekPractice(second);
        frame += 100;
        TestAssert.Equal(second + 100, session.PracticeFrame);
        TestAssert.True(session.TogglePause());
        session.SeekPractice(2 * second);
        frame += 200;
        TestAssert.Equal(2 * second, session.PracticeFrame);
        TestAssert.True(!session.TogglePause());
        frame += 1;
        TestAssert.Equal(2 * second + 1, session.PracticeFrame);
        frame += second;
        TestAssert.Equal(take.DurationFrames, session.PracticeFrame);
        session.SeekPractice(-1);
        TestAssert.Equal(0L, session.PracticeFrame);
        session.SeekPractice(long.MaxValue);
        TestAssert.Equal(take.DurationFrames, session.PracticeFrame);

        session.StopPlayback();
        TestAssert.Equal(0L, session.PracticeFrame);
        TestAssert.Equal(take, session.StartPractice());
        TestAssert.Equal(-2 * second, session.PracticeFrame);
    }

    private static void PracticeIsExclusive()
    {
        var session = new TakeSession(() => 0);
        TestAssert.True(session.StartPractice() == null);
        TestAssert.True(Record(session));
        session.Note(new NoteCommand(NoteCommandKind.On, 60), 0);
        PerformanceTake take = session.FinishRecording()!;
        TestAssert.Equal(take, session.StartPractice());
        TestAssert.True(session.IsPracticing && !session.IsIdle && !session.IsPlaying);
        TestAssert.True(session.StartPlayback() == null);
        TestAssert.True(session.TogglePause());
        TestAssert.True(session.IsPracticing && session.IsPaused && !session.IsPlaying);
        TestAssert.True(session.StartPractice() == null);
        TestAssert.True(!Record(session, discardUnsaved: true));
        TestAssert.True(!session.TryLoad(take, discardUnsaved: true));
        session.StopPlayback();
        TestAssert.True(session.IsIdle && !session.IsPaused && session.NeedsSaving);
        TestAssert.Equal(take, session.StartPlayback());
        TestAssert.True(session.StartPractice() == null);
        session.StopPlayback();
        TestAssert.True(Record(session, discardUnsaved: true));
        TestAssert.True(session.StartPractice() == null);
    }

    private static void ProtectUnsavedTake()
    {
        var session = new TakeSession(() => 0);
        TestAssert.True(Record(session));
        session.Note(new NoteCommand(NoteCommandKind.On, 60), 0);
        PerformanceTake first = session.FinishRecording()!;
        TestAssert.True(!Record(session));
        TestAssert.True(!session.TryLoad(first));
        TestAssert.True(Record(session, discardUnsaved: true));
        session.SetKeypadTuning(3);
        TestAssert.True(session.FinishRecording() == null);
        TestAssert.Equal(first, session.Current);
        TestAssert.True(session.NeedsSaving);

        session.MarkSaved(first);
        TestAssert.True(Record(session));
        session.Note(new NoteCommand(NoteCommandKind.On, 64), 0);
        PerformanceTake second = session.FinishRecording()!;
        session.MarkSaved(first);
        TestAssert.True(session.NeedsSaving);
        TestAssert.True(!session.TryLoad(first));
        TestAssert.Equal(second, session.Current);
        TestAssert.True(session.TryLoad(first, discardUnsaved: true));
        TestAssert.Equal(first, session.Current);
        TestAssert.True(Record(session));
        TestAssert.True(session.FinishRecording() == null);
        TestAssert.Equal(first, session.Current);
        TestAssert.True(!session.NeedsSaving);
    }

    private static void TimestampEventsFromInput()
    {
        long frame = 1_000;
        var session = new TakeSession(() => frame++);
        TestAssert.True(Record(session));
        frame = 1_240;
        session.Note(new NoteCommand(NoteCommandKind.On, 60), 1_120);
        session.KeyFace(0x10, true, PlayingZone.Main);
        frame = 1_480;
        session.SelectInstrument(PlayingZone.Right, Instrument.Harpsichord, 1_360);
        session.SetOctave(5, -2);
        frame = 1_960;
        TestAssert.Equal(960L, session.RecordingFrame);
        frame = 2_000;
        PerformanceTake take = session.FinishRecording()!;
        TestAssert.Equal(120L, take.Events[2].Frame);
        TestAssert.Equal(240L, take.Events[3].Frame);
        TestAssert.Equal(360L, take.Events[4].Frame);
        TestAssert.Equal(480L, take.Events[5].Frame);
        TestAssert.Equal(480L, take.Events[6].Frame);
        TestAssert.Equal(-2, take.Events[6].Semitones);
        TestAssert.Equal(1_000L, take.Events[^1].Frame);
    }

    private static void StopOnceAtCapacity()
    {
        var session = new TakeSession(() => 0);
        int notifications = 0;
        session.RecordingLimitReached += () =>
        {
            TestAssert.True(session.IsIdle && session.NeedsSaving);
            notifications++;
        };
        TestAssert.True(Record(session));
        session.Note(new NoteCommand(NoteCommandKind.On, 60), 0);
        // The octave fills the last slot, so the keypad tuning change is dropped.
        for (int i = 3; i < TakeRecorder.EventLimit - 1; i++) session.SetKeypadTuning(i % 2);
        session.SetOctave(5, -2);
        TestAssert.Equal(1, notifications);
        session.Note(new NoteCommand(NoteCommandKind.Off, 60), 1);
        TestAssert.Equal(1, notifications);
        PerformanceTake take = session.Current!;
        TestAssert.Equal(TakeRecorder.EventLimit + 1, take.Events.Count);
        TestAssert.Equal(TakeEventKind.Octave, take.Events[^2].Kind);
        // Finish released the held note at frame zero, before the late key-up.
        TestAssert.Equal(new TakeEvent(0, TakeEventKind.Note, new NoteCommand(NoteCommandKind.Off, 60)), take.Events[^1]);
    }
}

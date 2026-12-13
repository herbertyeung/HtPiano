using System.IO;

namespace HtPiano.Tests;

internal static class TakeFileTests
{
    internal static void Run()
    {
        string path = Path.GetTempFileName();
        try
        {
            LoadLegacyVelocities(path);
            RoundTripBothZones(path);
            RejectInvalidFiles(path);
            PreservePreviousFileOnWriteFailure(path);
            FinishAtCapacity(path);
        }
        finally
        {
            File.Delete(path);
        }
    }

    private static void LoadLegacyVelocities(string path)
    {
        // Independent v1 fixture with 12-byte events and no velocity field.
        using (var writer = new BinaryWriter(File.Create(path)))
        {
            writer.Write("HTKY"u8);
            writer.Write((ushort)1);
            writer.Write(48_000);
            writer.Write(24_000L);
            writer.Write((byte)4);
            writer.Write((sbyte)0);
            writer.Write((byte)0);
            writer.Write(4);
            WriteEvent(0, 5, 0, 0);
            WriteEvent(0, 5, 1, 2);
            WriteEvent(100, 1, 1, 64);
            WriteEvent(500, 2, 1, 64);

            void WriteEvent(long frame, byte op, byte zone, short value)
            {
                writer.Write(frame);
                writer.Write(op);
                writer.Write(zone);
                writer.Write(value);
            }
        }

        PerformanceTake take = TakeFile.Load(path);
        TestAssert.Equal(new NoteCommand(NoteCommandKind.On, 64, PlayingZone.Right, 127), take.Events[2].Note);
        TestAssert.Equal(new NoteCommand(NoteCommandKind.Off, 64, PlayingZone.Right, 0), take.Events[3].Note);
    }

    private static void RoundTripBothZones(string path)
    {
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 4, -2);
        var main = new NoteCommand(NoteCommandKind.On, 60, PlayingZone.Main, 78);
        var right = new NoteCommand(NoteCommandKind.On, 60, PlayingZone.Right, 114);
        recorder.Note(12, main);
        recorder.Note(12, right);
        recorder.KeyFace(12, 0x4f, true, PlayingZone.Right);
        recorder.SetKeypadTuning(13, 2);
        PerformanceTake original = recorder.Finish(50)!;
        TakeFile.Save(path, original);
        PerformanceTake loaded = TakeFile.Load(path);
        TestAssert.Equal(original.DurationFrames, loaded.DurationFrames);
        TestAssert.Equal(-2, loaded.InitialKeypadSemitones);
        TestAssert.Equal(Instrument.Marimba, loaded.Events[1].Instrument);
        TestAssert.Equal(main, loaded.Events[2].Note);
        TestAssert.Equal(right, loaded.Events[3].Note);
        TestAssert.Equal(PlayingZone.Right, loaded.Events[3].Zone);
        TestAssert.Equal(original.Events[4], loaded.Events[4]);
        TestAssert.Equal(original.Events[5], loaded.Events[5]);
        TestAssert.Equal(PlayingZone.Main, loaded.Events[^2].Note.Zone);
        TestAssert.Equal(PlayingZone.Right, loaded.Events[^1].Note.Zone);
    }

    private static void RejectInvalidFiles(string path)
    {
        File.WriteAllBytes(path, "oops"u8);
        TestAssert.Throws<InvalidDataException>(() => TakeFile.Load(path));

        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 4);
        recorder.Note(1, new NoteCommand(NoteCommandKind.On, 60));
        TakeFile.Save(path, recorder.Finish(2)!);
        byte[] data = File.ReadAllBytes(path);
        data[^1] = 1; // v2 permits velocity only on a note-on.
        File.WriteAllBytes(path, data);
        TestAssert.Throws<InvalidDataException>(() => TakeFile.Load(path));
        File.WriteAllBytes(path, data.AsSpan(0, data.Length - 1));
        TestAssert.Throws<InvalidDataException>(() => TakeFile.Load(path));
    }

    private static void PreservePreviousFileOnWriteFailure(string path)
    {
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 4);
        recorder.Note(1, new NoteCommand(NoteCommandKind.On, 60, Velocity: 0));
        PerformanceTake invalid = recorder.Finish(2)!;
        File.WriteAllBytes(path, "original"u8);
        TestAssert.Throws<InvalidDataException>(() => TakeFile.Save(path, invalid));
        TestAssert.True(File.ReadAllBytes(path).AsSpan().SequenceEqual("original"u8));
    }

    private static void FinishAtCapacity(string path)
    {
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 4);
        recorder.KeyFace(1, 0x10, true, PlayingZone.Main);
        recorder.Note(2, new NoteCommand(NoteCommandKind.On, 60));
        TestAssert.Throws<ArgumentOutOfRangeException>(() => recorder.Finish(1));
        const int limit = TakeRecorder.EventLimit;
        for (int i = 4; i < limit; i++) recorder.SetKeypadTuning(i, i % 2 == 0 ? 1 : 0);
        TestAssert.True(recorder.IsFull);
        TestAssert.Throws<InvalidOperationException>(() => recorder.SetOctave(limit, 5));
        TakeFile.Save(path, recorder.Finish(limit)!);
        TestAssert.Throws<InvalidOperationException>(() => recorder.Finish(limit));
        PerformanceTake take = TakeFile.Load(path);
        TestAssert.Equal(limit + 2, take.Events.Count);
        TestAssert.Equal(TakeEventKind.KeyFace, take.Events[^2].Kind);
        TestAssert.True(!take.Events[^2].Down);
        TestAssert.Equal(NoteCommandKind.Off, take.Events[^1].Note.Kind);
    }
}

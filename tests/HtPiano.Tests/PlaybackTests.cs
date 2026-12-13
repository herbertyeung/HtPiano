using System.IO;

namespace HtPiano.Tests;

internal static class PlaybackTests
{
    private const int Rate = AudioFormat.SampleRate;

    internal static void Run()
    {
        TransportRejectsStaleCompletions();
        WorkerReportsFailureOnce();
        using var mixer = new NativePiano(Path.Combine(AppContext.BaseDirectory, "instruments.htbank"));
        var error = TestAssert.Throws<AudioException>(() => mixer.Render(new short[1], 0));
        TestAssert.Equal(AudioFailure.IncompleteStereoFrame, error.Failure);
        LiveBurstMatchesRecording(mixer);
        SeekPreservesPcm(mixer);
        LongSeekSkipsReleasedVoices(mixer);
    }

    private static void TransportRejectsStaleCompletions()
    {
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 4);
        recorder.Note(0, new NoteCommand(NoteCommandKind.On, 60));
        PerformanceTake take = recorder.Finish(Rate)!;
        var transport = new PlaybackTransport();
        transport.Start(take);
        TakePlayback original = transport.Requested!;
        transport.Report(original, 120);
        transport.SetPaused(true);
        transport.Seek(240);
        TakePlayback previous = transport.Requested!;
        transport.Seek(360);
        transport.Report(original, 960);
        transport.Report(previous, 480);
        TestAssert.Equal(new PlaybackProgress(120, false, 360), transport.Progress);
        TestAssert.True(transport.Paused);
        transport.Report(transport.Requested!, 360);
        TestAssert.Equal(new PlaybackProgress(360, false), transport.Progress);
        transport.Seek(take.DurationFrames);
        TakePlayback end = transport.Requested!;
        transport.Report(end, take.DurationFrames);
        TestAssert.True(!transport.Progress.Finished);
        transport.SetPaused(false);
        transport.Report(end, take.DurationFrames);
        TestAssert.True(transport.Progress.Finished);
        transport.Stop();
        transport.Report(end, take.DurationFrames);
        TestAssert.Equal(new PlaybackProgress(0, true), transport.Progress);
    }

    private static void WorkerReportsFailureOnce()
    {
        using var reported = new ManualResetEventSlim();
        var failure = new IOException("Simulated missing bank");
        Exception? observed = null;
        int reports = 0;
        using var player = new WaveOutPlayer(0, error =>
        {
            observed = error;
            Interlocked.Increment(ref reports);
            reported.Set();
        }, () => throw failure);
        TestAssert.True(reported.Wait(TimeSpan.FromSeconds(5)), "The audio worker did not report its failure.");
        TestAssert.Equal(failure, observed);
        player.Send(new NoteCommand(NoteCommandKind.AllNotesOff), 1);
        player.Dispose();
        TestAssert.Equal(1, reports);
    }

    private static void LiveBurstMatchesRecording(NativePiano mixer)
    {
        var queue = new AudioCommandQueue();
        queue.Send(new NoteCommand(NoteCommandKind.AllNotesOff), 10);
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.YamahaC5, 4);
        void Send(long frame, NoteCommand command)
        {
            queue.Send(command, 100 + frame);
            recorder.Note(frame, command);
        }

        Send(0, new NoteCommand(NoteCommandKind.On, 60));
        Send(96, new NoteCommand(NoteCommandKind.Off, 60));
        Send(230, new NoteCommand(NoteCommandKind.On, 72));
        Send(310, new NoteCommand(NoteCommandKind.Off, 72));
        Send(470, new NoteCommand(NoteCommandKind.On, 65));
        var batch = new AudioChange[AudioCommandQueue.Capacity];
        int count = queue.Drain(batch, out bool reset);
        TestAssert.True(reset);
        mixer.ClearImmediately();
        var live = new short[4096 * 2];
        const int samples = 480 * 2;
        int used = WaveOutPlayer.RenderLive(mixer, live.AsSpan(0, samples), .65f, batch.AsSpan(0, count), 100);
        TestAssert.Equal(count, used);
        TestAssert.True(live.Any(sample => sample != 0), "A reset dropped a short tap.");

        // A second drain spans two free buffers. Its first attack is 20 frames after the previous one.
        Send(490, new NoteCommand(NoteCommandKind.On, 69));
        Send(960, new NoteCommand(NoteCommandKind.Off, 65));
        Send(1_000, new NoteCommand(NoteCommandKind.Off, 69));
        count = queue.Drain(batch, out reset);
        TestAssert.True(!reset);
        used = WaveOutPlayer.RenderLive(mixer, live.AsSpan(samples, samples), .65f, batch.AsSpan(0, count), 580);
        TestAssert.Equal(1, used);
        used += WaveOutPlayer.RenderLive(mixer, live.AsSpan(2 * samples, samples), .65f,
            batch.AsSpan(used, count - used), 1_060);
        TestAssert.Equal(count, used);
        mixer.Render(live.AsSpan(3 * samples), .65f);

        // hp_all_off clears notes but does not rewind the native session's output history.
        using var fresh = new NativePiano(Path.Combine(AppContext.BaseDirectory, "instruments.htbank"));
        var replay = new short[live.Length];
        new TakePlayback(recorder.Finish(1_500)!).Render(fresh, replay, .65f);
        TestAssert.True(live.AsSpan().SequenceEqual(replay), "Live and recorded attacks differ.");
    }

    private static void SeekPreservesPcm(NativePiano mixer)
    {
        var recorder = new TakeRecorder(Instrument.Harpsichord, Instrument.Marimba, 4);
        recorder.Note(0, new NoteCommand(NoteCommandKind.On, 60));
        recorder.Note(1_000, new NoteCommand(NoteCommandKind.Off, 60));
        recorder.SelectInstrument(12_000, PlayingZone.Main, Instrument.YamahaC5);
        recorder.Note(Rate, new NoteCommand(NoteCommandKind.On, 64, PlayingZone.Right, 92));
        recorder.Note(Rate, new NoteCommand(NoteCommandKind.On, 60));
        recorder.Note(Rate + 30, new NoteCommand(NoteCommandKind.ZoneNotesOff, Zone: PlayingZone.Main));
        recorder.Note(2 * Rate, new NoteCommand(NoteCommandKind.On, 64, PlayingZone.Right, 98));
        recorder.Note(2 * Rate + 1_200, new NoteCommand(NoteCommandKind.Off, 64, PlayingZone.Right));
        recorder.Note(3 * Rate, new NoteCommand(NoteCommandKind.On, 60));
        PerformanceTake take = recorder.Finish(4 * Rate)!;
        short[] scratch = new short[4096 * 2];
        short[] expected = new short[4 * Rate * 2];
        mixer.ClearImmediately();
        new TakePlayback(take).Render(mixer, expected, .8f);
        foreach (int target in new[] { 1_500, Rate - 1, Rate, Rate + 1_200, 2 * Rate - 100, 2 * Rate + 1_400, 3 * Rate + 800 })
        {
            mixer.ClearImmediately();
            var cursor = new TakePlayback(take, target);
            while (!cursor.Prepare(mixer, scratch, .8f)) { }
            TestAssert.Equal((long)target, cursor.PositionFrames);
            cursor.Render(mixer, scratch, .8f);
            TestAssert.True(scratch.AsSpan().SequenceEqual(expected.AsSpan(target * 2, scratch.Length)),
                $"PCM diverged after seeking to frame {target}.");
        }
    }

    private static void LongSeekSkipsReleasedVoices(NativePiano mixer)
    {
        var recorder = new TakeRecorder(Instrument.YamahaC5, Instrument.Marimba, 4);
        int[] triad = [60, 64, 67];
        for (int second = 0; second <= 600; second++)
        {
            long start = second * Rate;
            foreach (int pitch in triad)
                recorder.Note(start, new NoteCommand(NoteCommandKind.On, pitch));
            foreach (int pitch in triad)
                recorder.Note(start + Rate / 2, new NoteCommand(NoteCommandKind.Off, pitch));
        }
        mixer.ClearImmediately();
        var cursor = new TakePlayback(recorder.Finish(601 * Rate)!, 600 * Rate);
        TestAssert.True(cursor.Prepare(mixer, new short[4096 * 2], .8f),
            "Seeking after a long rest should require at most one render chunk.");
        TestAssert.Equal(600L * Rate, cursor.PositionFrames);
    }
}

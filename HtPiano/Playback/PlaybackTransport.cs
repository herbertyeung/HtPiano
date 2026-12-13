namespace HtPiano;

internal readonly record struct PlaybackProgress(long Frames, bool Finished, long? SeekTarget = null);

// Accessed under the player's lock. Only the worker mutates a requested cursor.
internal sealed class PlaybackTransport
{
    public TakePlayback? Requested { get; private set; }
    public bool Paused { get; private set; }
    public PlaybackProgress Progress { get; private set; } = new(0, true);

    public void Start(PerformanceTake take)
    {
        Requested = new TakePlayback(take);
        Paused = false;
        Progress = new(0, false);
    }

    public void Seek(long frame)
    {
        if (Requested == null) return;
        ArgumentOutOfRangeException.ThrowIfNegative(frame);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(frame, Requested.Take.DurationFrames);
        Requested = new TakePlayback(Requested.Take, frame);
        Progress = new(Progress.Frames, false, frame);
    }

    public void SetPaused(bool paused)
    {
        if (Requested == null) return;
        Paused = paused;
        if (paused) Progress = Progress with { Finished = false };
    }

    public void Stop()
    {
        Requested = null;
        Paused = false;
        Progress = new(0, true);
    }

    public void Report(TakePlayback cursor, long completed)
    {
        // A seek, stop or new play can supersede the cursor during a render.
        if (!ReferenceEquals(Requested, cursor)) return;
        Progress = new(completed, !Paused && cursor.Finished && completed >= cursor.PositionFrames);
    }
}

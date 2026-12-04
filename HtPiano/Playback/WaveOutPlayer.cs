namespace HtPiano;

/// <summary>Owns the default Windows output device on one dedicated worker.</summary>
internal sealed class WaveOutPlayer : IDisposable
{
    // The shorter 15 ms queue broke up on the Windows output path.
    private const int BufferCount = 4;
    private const int BufferMilliseconds = 10;
    private const int BufferSamples = AudioFormat.SampleRate * BufferMilliseconds / 1000 * AudioFormat.Channels;
    private const int SeekChunkSamples = 4096 * AudioFormat.Channels;
    private const int CommandCapacity = 512;
    private const int NotesPerZone = 128;
    private readonly object _gate = new();
    private readonly AutoResetEvent _wake = new(false);
    private readonly Queue<AudioChange> _changes = new(CommandCapacity);
    private readonly byte[] _desiredVelocities = new byte[2 * NotesPerZone];
    private readonly Instrument[] _instruments = new Instrument[2];
    private readonly Action<string?> _report;
    private readonly Func<NativePiano> _createMixer;
    private bool _metronome;
    private int _bpm = 120;
    private bool _resync;
    private bool _stopping;
    private float _volume;

    // Only the worker advances a cursor. Replacing it on seek or play rejects stale progress.
    private TakePlayback? _requestedPlayback;
    private bool _playbackPaused;
    private bool _playbackFinished;
    private long _completedFrames;

    public WaveOutPlayer(float volume, Action<string?> report, Func<NativePiano> createMixer)
    {
        _volume = volume;
        _report = report;
        _createMixer = createMixer;
        // Closing the UI requests shutdown; the worker returns native buffers.
        var worker = new Thread(Run) { Name = "HtPiano audio" };
        try
        {
            worker.Start();
        }
        catch
        {
            _wake.Dispose();
            throw;
        }
    }

    public void SetVolume(float volume) => Volatile.Write(ref _volume, volume);

    public void StartPlayback(PerformanceTake take)
    {
        ArgumentNullException.ThrowIfNull(take);
        var playback = new TakePlayback(take);
        lock (_gate)
        {
            if (_stopping) return;
            _playbackPaused = false;
            ChangeTransport(playback, 0);
        }
    }

    public void SeekPlayback(PerformanceTake take, long frame)
    {
        ArgumentOutOfRangeException.ThrowIfNegative(frame);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(frame, take.DurationFrames);
        lock (_gate)
        {
            if (_stopping || _requestedPlayback == null) return;
            ChangeTransport(new TakePlayback(take, frame), frame);
        }
    }

    public void SetPlaybackPaused(bool paused)
    {
        lock (_gate)
        {
            if (_stopping || _requestedPlayback == null) return;
            _playbackPaused = paused;
            if (paused) _playbackFinished = false;
            _wake.Set();
        }
    }

    public void StopPlayback()
    {
        lock (_gate)
        {
            if (_requestedPlayback == null || _stopping) return;
            ChangeTransport(null, 0);
        }
    }

    public (long Frames, bool Finished) PlaybackProgress()
    {
        lock (_gate)
        {
            return (_completedFrames, _playbackFinished || _requestedPlayback == null);
        }
    }

    // Caller holds _gate. TakeChanges reconstructs live settings after a stop.
    private void ChangeTransport(TakePlayback? playback, long frame)
    {
        _requestedPlayback = playback;
        _completedFrames = frame;
        _playbackFinished = false;
        _changes.Clear();
        Array.Clear(_desiredVelocities);
        _resync = true;
        _wake.Set();
    }

    public void Send(NoteCommand command)
    {
        lock (_gate)
        {
            if (_stopping || _requestedPlayback != null) return;
            if (command.Kind == NoteCommandKind.AllNotesOff)
            {
                Array.Clear(_desiredVelocities);
                _resync = true;
            }
            else if (command.Kind == NoteCommandKind.ZoneNotesOff)
            {
                ClearDesiredZone(command.Zone);
            }
            else
            {
                _desiredVelocities[(int)command.Zone * NotesPerZone + command.MidiNote] =
                    command.Kind == NoteCommandKind.On ? command.Velocity : (byte)0;
            }

            Enqueue(new AudioChange(ChangeKind.Note, Note: command));
        }
    }

    public void SelectInstrument(PlayingZone zone, Instrument instrument)
    {
        lock (_gate)
        {
            if (_stopping || _instruments[(int)zone] == instrument) return;
            _instruments[(int)zone] = instrument;
            ClearDesiredZone(zone);
            if (_requestedPlayback == null)
            {
                Enqueue(new AudioChange(ChangeKind.Instrument, Zone: zone, Instrument: instrument));
            }
        }
    }

    public void ConfigureMetronome(bool enabled, int bpm)
    {
        lock (_gate)
        {
            if (_stopping || (_metronome == enabled && _bpm == bpm)) return;
            _metronome = enabled;
            _bpm = bpm;
            if (_requestedPlayback == null)
            {
                Enqueue(new AudioChange(ChangeKind.Metronome, MetroEnabled: enabled, Bpm: bpm));
            }
        }
    }

    public void Dispose()
    {
        lock (_gate)
        {
            if (!_stopping)
            {
                _stopping = true;
                _wake.Set();
            }
        }
    }

    private void ClearDesiredZone(PlayingZone zone) =>
        Array.Clear(_desiredVelocities, (int)zone * NotesPerZone, NotesPerZone);

    // Called with the mailbox lock held; the current desired state repairs any overflow.
    private void Enqueue(AudioChange change)
    {
        if (_changes.Count == CommandCapacity) _resync = true;
        if (!_resync) _changes.Enqueue(change);
        _wake.Set();
    }

    private void Run()
    {
        try
        {
            using NativePiano mixer = _createMixer();
            using var device = new WaveOutDevice(BufferCount, BufferSamples, _report,
                AudioFormat.SampleRate, AudioFormat.Channels);
            var pending = new AudioChange[CommandCapacity];
            var samples = new short[BufferSamples];
            var seekScratch = new short[SeekChunkSamples];
            WaitHandle[] waits = [_wake, device.Completed];
            bool starting = true;
            TakePlayback? playback = null;
            var bufferEnds = new long[BufferCount];
            long completed = 0;
            short lastPlaybackLeft = 0, lastPlaybackRight = 0;
            bool fadeIn = false;

            while (TakeChanges(pending, out int count, out bool resync, out TakePlayback? requested, out bool paused))
            {
                if (!ReferenceEquals(playback, requested))
                {
                    if (requested != null)
                    {
                        device.Flush();
                        mixer.ClearImmediately();
                    }
                    else if (fadeIn)
                    {
                        // The pause already faded the device output, not the sampler state.
                        mixer.ClearImmediately();
                    }
                    else
                    {
                        // Discarding queued PCM cuts a held note at an arbitrary phase.
                        // Let the queue drain in order and follow it with a short release.
                        mixer.Apply(new NoteCommand(NoteCommandKind.AllNotesOff));
                    }
                    Array.Clear(bufferEnds);
                    completed = requested?.StartFrame ?? 0;
                    playback = requested;
                    lastPlaybackLeft = lastPlaybackRight = 0;
                    fadeIn = completed != 0;
                    if (playback != null)
                    {
                        mixer.ConfigureMetronome(false, 120);
                    }
                }
                else if (resync)
                {
                    // Leave a running click alone when focus changes; at most one queued buffer group remains.
                    if (mixer.MetronomePlaying)
                    {
                        mixer.Apply(new NoteCommand(NoteCommandKind.AllNotesOff));
                    }
                    else
                    {
                        device.Flush();
                        mixer.ClearImmediately();
                    }
                }

                if (playback != null && !playback.Prepare(mixer, seekScratch, Volatile.Read(ref _volume)))
                    continue;

                for (int i = 0; i < count; i++)
                {
                    AudioChange change = pending[i];
                    switch (change.Kind)
                    {
                        case ChangeKind.Note:
                            mixer.Apply(change.Note);
                            break;
                        case ChangeKind.Instrument:
                            mixer.SelectInstrument(change.Zone, change.Instrument);
                            break;
                        case ChangeKind.Metronome:
                            mixer.ConfigureMetronome(change.MetroEnabled, change.Bpm);
                            break;
                    }
                }

                // Clear before scanning headers so completions during the scan aren't lost.
                device.Completed.Reset();
                bool buffersPending = false;
                for (int i = 0; i < device.Buffers.Length; i++)
                {
                    WaveOutDevice.Buffer buffer = device.Buffers[i];
                    if (!buffer.IsAvailable)
                    {
                        buffersPending = true;
                        continue;
                    }

                    float volume = Volatile.Read(ref _volume);
                    if (playback == null)
                    {
                        mixer.Render(samples, volume);
                    }
                    else
                    {
                        // This header has returned from the driver. Its end is a better
                        // UI clock than the render cursor, which leads by up to four buffers.
                        completed = Math.Max(completed, bufferEnds[i]);
                        bufferEnds[i] = 0;
                        if (paused)
                        {
                            fadeIn = true;
                            if (lastPlaybackLeft == 0 && lastPlaybackRight == 0) continue;
                            // Fade from the last queued sample without consuming any take frames.
                            FillPauseFade(samples, lastPlaybackLeft, lastPlaybackRight);
                            lastPlaybackLeft = lastPlaybackRight = 0;
                        }
                        else
                        {
                            if (playback.Finished) continue;
                            playback.Render(mixer, samples, volume);
                            bufferEnds[i] = playback.PositionFrames;
                            if (fadeIn)
                            {
                                FadeIn(samples);
                                fadeIn = false;
                            }
                            lastPlaybackLeft = samples[^2];
                            lastPlaybackRight = samples[^1];
                        }
                    }

                    device.Write(buffer, samples);
                    buffersPending = true;
                }
                if (playback != null)
                {
                    ReportPlayback(playback, completed);
                }

                if (starting)
                {
                    _report(null);
                    starting = false;
                }

                WaitHandle.WaitAny(waits, (paused || playback?.Finished == true) && !buffersPending
                    ? Timeout.Infinite : BufferMilliseconds);
            }
        }
        catch (Exception error)
        {
            _report(error.Message);
        }
        finally
        {
            lock (_gate)
            {
                _stopping = true;
                _requestedPlayback = null;
                _wake.Dispose();
            }
        }
    }

    private static void FillPauseFade(Span<short> stereo, short left, short right)
    {
        const int last = AudioFormat.CutFadeFrames - 1;
        for (int frame = 0; frame <= last; frame++)
        {
            stereo[frame * 2] = (short)(left * (last - frame) / last);
            stereo[frame * 2 + 1] = (short)(right * (last - frame) / last);
        }
        stereo[(AudioFormat.CutFadeFrames * 2)..].Clear();
    }

    private static void FadeIn(Span<short> stereo)
    {
        const int last = AudioFormat.CutFadeFrames - 1;
        for (int frame = 0; frame < last; frame++)
        {
            stereo[frame * 2] = (short)(stereo[frame * 2] * frame / last);
            stereo[frame * 2 + 1] = (short)(stereo[frame * 2 + 1] * frame / last);
        }
    }

    private void ReportPlayback(TakePlayback playback, long completed)
    {
        lock (_gate)
        {
            if (!ReferenceEquals(_requestedPlayback, playback)) return;
            _completedFrames = completed;
            _playbackFinished = !_playbackPaused && playback.Finished && completed >= playback.PositionFrames;
        }
    }

    private bool TakeChanges(AudioChange[] pending, out int count, out bool resync, out TakePlayback? playback, out bool paused)
    {
        lock (_gate)
        {
            playback = _requestedPlayback;
            paused = playback != null && _playbackPaused;
            resync = _resync;
            count = 0;
            if (_stopping) return false;
            if (playback != null)
            {
                _resync = false;
                return true;
            }
            if (resync)
            {
                for (int zone = 0; zone < _instruments.Length; zone++)
                {
                    pending[count++] = new AudioChange(ChangeKind.Instrument,
                        Zone: (PlayingZone)zone, Instrument: _instruments[zone]);
                }
                pending[count++] = new AudioChange(ChangeKind.Metronome, MetroEnabled: _metronome, Bpm: _bpm);
                for (int note = 0; note < _desiredVelocities.Length; note++)
                {
                    if (_desiredVelocities[note] != 0)
                    {
                        pending[count++] = new AudioChange(ChangeKind.Note, new NoteCommand(
                            NoteCommandKind.On, note % NotesPerZone, (PlayingZone)(note / NotesPerZone), _desiredVelocities[note]));
                    }
                }
            }
            else
            {
                count = _changes.Count;
                _changes.CopyTo(pending, 0);
            }

            _changes.Clear();
            _resync = false;
            return true;
        }
    }

    private enum ChangeKind { Note, Instrument, Metronome }

    private readonly record struct AudioChange(ChangeKind Kind, NoteCommand Note = default,
        PlayingZone Zone = default, Instrument Instrument = default, bool MetroEnabled = false, int Bpm = 120);
}

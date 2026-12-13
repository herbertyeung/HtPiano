namespace HtPiano;

/// <summary>Owns the default Windows output device on one dedicated worker.</summary>
internal sealed class WaveOutPlayer : IDisposable
{
    // The shorter 15 ms queue broke up on the Windows output path.
    private const int BufferCount = 4;
    private const int BufferMilliseconds = 10;
    private const int BufferFrames = AudioFormat.SampleRate * BufferMilliseconds / 1000;
    private const int BufferSamples = BufferFrames * AudioFormat.Channels;
    private const int SeekChunkSamples = 4096 * AudioFormat.Channels;
    private readonly object _gate = new();
    private readonly AutoResetEvent _wake = new(false);
    private readonly AudioCommandQueue _commands = new();
    private readonly PlaybackTransport _transport = new();
    private readonly Action<Exception?> _report;
    private readonly Func<NativePiano> _createMixer;
    private bool _stopping;
    private float _volume;

    public WaveOutPlayer(float volume, Action<Exception?> report, Func<NativePiano> createMixer)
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
        lock (_gate)
        {
            if (_stopping) return;
            _transport.Start(take);
            _wake.Set();
        }
    }

    public void SeekPlayback(long frame)
    {
        lock (_gate)
        {
            if (_stopping) return;
            _transport.Seek(frame);
            _wake.Set();
        }
    }

    public void SetPlaybackPaused(bool paused)
    {
        lock (_gate)
        {
            if (_stopping) return;
            _transport.SetPaused(paused);
            _wake.Set();
        }
    }

    public void StopPlayback()
    {
        lock (_gate)
        {
            if (_stopping || _transport.Requested == null) return;
            _transport.Stop();
            _commands.Reset();
            _wake.Set();
        }
    }

    public PlaybackProgress PlaybackProgress()
    {
        lock (_gate) return _transport.Progress;
    }

    public void Send(NoteCommand command, long inputFrame)
    {
        lock (_gate)
        {
            if (_stopping || _transport.Requested != null) return;
            _commands.Send(command, inputFrame);
            _wake.Set();
        }
    }

    public void SelectInstrument(PlayingZone zone, Instrument instrument, long inputFrame)
    {
        lock (_gate)
        {
            if (!_stopping && _commands.SelectInstrument(zone, instrument, inputFrame) && _transport.Requested == null)
                _wake.Set();
        }
    }

    public void ConfigureMetronome(bool enabled, int bpm)
    {
        lock (_gate)
        {
            if (!_stopping && _commands.ConfigureMetronome(enabled, bpm) && _transport.Requested == null)
                _wake.Set();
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

    private void Run()
    {
        Exception? failure = null;
        try
        {
            using NativePiano mixer = _createMixer();
            using var device = new WaveOutDevice(BufferCount, BufferSamples, error => failure = error,
                AudioFormat.SampleRate, AudioFormat.Channels);
            Pump(mixer, device);
        }
        catch (Exception error)
        {
            failure = error;
        }
        finally
        {
            lock (_gate)
            {
                _stopping = true;
                _transport.Stop();
                _wake.Dispose();
            }
        }
        // Publish one terminal failure after releasing both device and sampler, so retry is safe.
        if (failure != null) _report(failure);
    }

    private void Pump(NativePiano mixer, WaveOutDevice device)
    {
        var pending = new AudioChange[AudioCommandQueue.Capacity];
        var samples = new short[BufferSamples];
        var seekScratch = new short[SeekChunkSamples];
        WaitHandle[] waits = [_wake, device.Completed];
        bool starting = true;
        TakePlayback? playback = null;
        var bufferEnds = new long[BufferCount];
        long completed = 0;
        short lastPlaybackLeft = 0, lastPlaybackRight = 0;
        bool fadeIn = false;

        while (true)
        {
            // Clear before scanning headers so completions during the scan aren't lost.
            device.Completed.Reset();
            int available = 0;
            foreach (var buffer in device.Buffers)
                if (buffer.IsAvailable) available++;
            bool canFlush = playback == null && !mixer.MetronomePlaying;
            TakePlayback? requested;
            bool paused;
            int count = 0;
            long inputStart = 0;
            bool resync = false;
            lock (_gate)
            {
                if (_stopping) return;
                requested = _transport.Requested;
                paused = _transport.Paused;
                if (requested == null && (available > 0 || (canFlush && _commands.RequiresReset)))
                {
                    count = _commands.Drain(pending, out resync);
                    // Align to the input clock, not the first attack in each buffer. Keep the
                    // current instant inside the final buffer even on a same-tick press.
                    if (count > 0)
                        inputStart = AudioFormat.InputFrame() + 1 - Math.Max(1, available) * BufferFrames;
                }
            }

            // Leave live commands queued until there is a buffer to render their timing into.
            if (requested == null && available == 0 && !resync)
            {
                WaitHandle.WaitAny(waits, BufferMilliseconds);
                continue;
            }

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

            bool buffersPending = false;
            int firstChange = 0;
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
                    firstChange += RenderLive(mixer, samples, volume, pending.AsSpan(firstChange, count - firstChange), inputStart);
                    inputStart += BufferFrames;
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
                lock (_gate) _transport.Report(playback, completed);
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

    internal static int RenderLive(NativePiano mixer, Span<short> stereo, float volume,
        ReadOnlySpan<AudioChange> changes, long inputStart)
    {
        int consumed = 0;
        int offset = 0;
        foreach (AudioChange change in changes)
        {
            // Late commands catch up in order. A future command belongs to the next buffer.
            if (change.InputFrame > inputStart)
            {
                long frame = change.InputFrame - inputStart;
                if (frame >= stereo.Length / AudioFormat.Channels) break;
                int next = (int)frame * AudioFormat.Channels;
                if (next > offset)
                {
                    mixer.Render(stereo[offset..next], volume);
                    offset = next;
                }
            }
            consumed++;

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
        mixer.Render(stereo[offset..], volume);
        return consumed;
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
}

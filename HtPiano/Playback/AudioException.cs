namespace HtPiano;

internal enum AudioFailure
{
    AbiMismatch, NativeCall, EventDelivery, IncompleteStereoFrame,
    OpenDevice, PrepareBuffer, PlayBuffer, StopDevice, ReturnBuffer, CloseDevice
}

internal sealed class AudioException(AudioFailure failure, long? status = null, string? operation = null,
    Exception? inner = null) : InvalidOperationException(
        status == null ? failure.ToString() : $"{operation ?? failure.ToString()} failed (status {status}).", inner)
{
    public AudioFailure Failure { get; } = failure;
    public long? Status { get; } = status;
    public string? Operation { get; } = operation;
}

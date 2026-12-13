using System.IO;

namespace HtPiano;

internal static class UiError
{
    public static string Recording(Exception error) => error is InvalidDataException or EndOfStreamException
        ? UiLanguage.Get("Lang.Recording.InvalidFile") : error.Message;

    public static string Audio(Exception error)
    {
        if (error is not AudioException audio) return error.Message;
        if (audio.Failure == AudioFailure.EventDelivery) return UiLanguage.Get("Lang.Audio.EventDeliveryFailed");
        if (audio.Failure == AudioFailure.IncompleteStereoFrame) return UiLanguage.Get("Lang.Audio.IncompleteStereoFrame");
        if (audio.Status is not long status) return error.Message;

        return audio.Failure switch
        {
            AudioFailure.AbiMismatch => UiLanguage.Format("Lang.Audio.AbiMismatch", status),
            AudioFailure.NativeCall when audio.Operation != null =>
                UiLanguage.Format("Lang.Audio.NativeFailure", audio.Operation, status),
            AudioFailure.OpenDevice => UiLanguage.Format("Lang.Audio.WinMM.Open", status),
            AudioFailure.PrepareBuffer => UiLanguage.Format("Lang.Audio.WinMM.PrepareBuffer", status),
            AudioFailure.PlayBuffer => UiLanguage.Format("Lang.Audio.WinMM.Play", status),
            AudioFailure.StopDevice => UiLanguage.Format("Lang.Audio.WinMM.Stop", status),
            AudioFailure.ReturnBuffer => UiLanguage.Format("Lang.Audio.WinMM.ReturnBuffer", status),
            AudioFailure.CloseDevice => UiLanguage.Format("Lang.Audio.WinMM.Close", status),
            _ => error.Message
        };
    }
}

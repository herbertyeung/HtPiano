using System.IO;
using System.Windows;
using Microsoft.Win32;

namespace HtPiano;

public partial class MainWindow
{
    private string? _startupRecording;

    private static string RecordingFilter => UiLanguage.Get("Lang.RecordingFileType").Replace('|', ' ') + " (*.htkeys)|*.htkeys";

    private void SaveTake(object sender, RoutedEventArgs args)
    {
        if (_session.IsIdle && _session.Current is { } take)
            TrySavePerformance(take);
    }

    private bool ConfirmCloseRecording()
    {
        if (_session.IsRecording) FinishRecording();
        return ConfirmUnsavedTake(closing: true, out _);
    }

    private bool ConfirmUnsavedTake(bool closing, out bool discard)
    {
        discard = false;
        if (!_session.NeedsSaving || _session.Current is not { } take) return true;

        var dialog = new CloseRecordingDialog(this, closing);
        if (dialog.ShowDialog() != true) return false;
        discard = dialog.DiscardRequested;
        return discard || TrySavePerformance(take);
    }

    private bool TrySavePerformance(PerformanceTake take)
    {
        var dialog = new SaveFileDialog
        {
            Filter = RecordingFilter,
            DefaultExt = ".htkeys",
            Title = UiLanguage.Get("Lang.SavePerformance")
        };
        if (dialog.ShowDialog(this) != true) return false;

        try
        {
            TakeFile.Save(dialog.FileName, take);
            _session.MarkSaved(take);
            SetIdleTakeStatus(new("Lang.PerformanceSaved"));
            return true;
        }
        catch (Exception error) when (error is IOException or InvalidDataException or UnauthorizedAccessException)
        {
            ReportRecordingError(UiLanguage.Get("Lang.SavePerformanceFailed"), error);
            return false;
        }
    }

    private void OpenTake(object sender, RoutedEventArgs args)
    {
        if (!_audioReady || !_session.IsIdle) return;
        var dialog = new OpenFileDialog
        {
            Filter = RecordingFilter,
            DefaultExt = ".htkeys",
            Title = UiLanguage.Get(PracticeLayout ? "Lang.PracticeOpen" : "Lang.OpenPerformance")
        };
        if (dialog.ShowDialog(this) == true) OpenRecording(dialog.FileName);
    }

    private void OpenRecording(string path)
    {
        // Saving may replace the very file selected in the open dialog.
        if (!ConfirmUnsavedTake(closing: false, out bool discard) || !_audioReady) return;
        PerformanceTake loaded;
        try
        {
            loaded = TakeFile.Load(path);
        }
        catch (Exception error) when (error is IOException or InvalidDataException or UnauthorizedAccessException)
        {
            ReportRecordingError(UiLanguage.Get("Lang.OpenPerformanceFailed"), error);
            return;
        }

        if (_session.TryLoad(loaded, discard)) StartTakePlayback();
    }

    private void ReportRecordingError(string message, Exception error) =>
        MessageBox.Show(this, message + Environment.NewLine + UiError.Recording(error), "HtPiano",
            MessageBoxButton.OK, MessageBoxImage.Warning);
}

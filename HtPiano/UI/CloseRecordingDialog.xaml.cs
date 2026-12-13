using System.Windows;
using System.Windows.Controls;

namespace HtPiano;

internal partial class CloseRecordingDialog : Window
{
    internal CloseRecordingDialog(Window owner, bool closing)
    {
        InitializeComponent();
        if (!closing) Prompt.SetResourceReference(TextBlock.TextProperty, "Lang.SavePerformanceBeforeReplacing");
        Owner = owner;
    }

    internal bool DiscardRequested { get; private set; }

    private void Save(object sender, RoutedEventArgs args) => DialogResult = true;

    private void Discard(object sender, RoutedEventArgs args)
    {
        DiscardRequested = true;
        DialogResult = true;
    }
}

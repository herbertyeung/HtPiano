using System.Globalization;
using System.Windows;
using System.Windows.Media;

namespace HtPiano;

/// <summary>One drawing surface. All positions are derived from the take clock, including after a seek.</summary>
internal sealed class PracticeWaterfall : FrameworkElement
{
    private const long LookAhead = 5 * AudioFormat.SampleRate / 2;
    private const long Preview = AudioFormat.SampleRate / 4;
    private static readonly Typeface LabelFont = new("Segoe UI Semibold");
    private static readonly Pen GridLine = Line(0x2E, 0x47, 0x43, 1);
    private static readonly Pen Strike = Line(0xF4, 0xCE, 0x83, 2);
    private static readonly Brush LeftBand = new SolidColorBrush(Color.FromRgb(17, 36, 31));
    private static readonly Brush RightBand = new SolidColorBrush(Color.FromRgb(17, 35, 43));
    private readonly Dictionary<int, (double X, string Label)> _lanes = [];
    private readonly Dictionary<int, Brush> _targets = [];
    private readonly Brush?[] _pitches = new Brush?[128];
    private readonly List<PracticeCue> _visible = [];
    private readonly List<(Rect Bounds, FormattedText Label, Brush Hand, bool Due)> _badges = [];
    private readonly Dictionary<int, double> _lastBottom = [];
    private Dictionary<PracticeCue, double> _positions = [];
    private Dictionary<PracticeCue, double> _nextPositions = [];
    private readonly Dictionary<int, FormattedText> _labels = [];
    private ComputerKeyboard? _keyboard;
    private long _frame;
    private double _laneWidth;
    private double _dpi;
    private int _baseNote;

    public void Show(PracticeGuide? guide, long frame, ComputerKeyboard keyboard, PianoInput piano, PianoKey[] keys)
    {
        _keyboard = keyboard;
        if (guide == null || frame < _frame || frame - _frame > Preview) _positions.Clear();
        _frame = frame;
        _baseNote = piano.MidiNote(0);
        _targets.Clear();
        Array.Clear(_pitches);
        _visible.Clear();
        if (guide != null)
        {
            long horizon = frame > long.MaxValue - LookAhead ? long.MaxValue : frame + LookAhead;
            guide.Query(frame, horizon, _visible);
            var left = (Brush)FindResource("LeftHand");
            var right = (Brush)FindResource("RightHand");
            foreach (PracticeCue cue in _visible)
            {
                if (cue.Start - frame > Preview) break;
                Brush hand = cue.Zone == PlayingZone.Main ? left : right;
                if (cue.ScanCode != 0) _targets.TryAdd(cue.ScanCode, hand);
                _pitches[cue.MidiNote] ??= hand;
            }
        }
        keyboard.ShowTargets(_targets);
        foreach (PianoKey key in keys)
        {
            int midi = piano.MidiNote(key.Offset);
            key.ShowTarget(midi < 128 ? _pitches[midi] : null);
        }
        InvalidateVisual();
    }

    protected override void OnRender(DrawingContext drawing)
    {
        double width = ActualWidth;
        double line = ActualHeight - 5;
        if (width < 120 || line < 1 || _keyboard == null) return;
        double split = width * 12 / 19;
        drawing.DrawRectangle(LeftBand, null, new Rect(0, 0, split, line));
        drawing.DrawRectangle(RightBand, null, new Rect(split, 0, width - split, line));
        for (int column = 1; column < 19; column++)
        {
            double x = width * column / 19;
            drawing.DrawLine(GridLine, new Point(x, 0), new Point(x, line));
        }

        double step = line / 5;
        double phase = (double)(_frame % (AudioFormat.SampleRate / 2)) / (AudioFormat.SampleRate / 2);
        for (int i = 0; i <= 5; i++)
        {
            double y = (i + phase) * step;
            if (y > 0 && y < line) drawing.DrawLine(GridLine, new Point(0, y), new Point(width, y));
        }
        drawing.DrawLine(Strike, new Point(0, line), new Point(width, line));
        if (_visible.Count == 0 || _keyboard.ActualWidth <= 0) return;

        double dpi = VisualTreeHelper.GetDpi(this).PixelsPerDip;
        if (_dpi != dpi || _laneWidth != _keyboard.ActualWidth)
        {
            _dpi = dpi;
            _laneWidth = _keyboard.ActualWidth;
            _keyboard.GetPracticeLanes(_lanes);
            _labels.Clear();
            _positions.Clear();
        }

        var left = (Brush)FindResource("LeftHand");
        var right = (Brush)FindResource("RightHand");
        _badges.Clear();
        _lastBottom.Clear();
        _nextPositions.Clear();
        foreach (PracticeCue cue in _visible)
        {
            bool main = cue.Zone == PlayingZone.Main;
            bool mapped = _lanes.TryGetValue(cue.ScanCode, out var lane);
            int id = cue.ScanCode == 0 ? -cue.MidiNote - 1 : cue.ScanCode;
            double bottom = line - Math.Max(0, cue.Start - _frame) * (line / LookAhead);
            // Multiple attacks can occupy one display pixel in a dense recording.
            int key = main ? id : id + 1024;
            if (_lastBottom.TryGetValue(key, out double previous) && previous - bottom < 1) continue;
            _lastBottom[key] = bottom;
            if (!_labels.TryGetValue(id, out FormattedText? label))
            {
                string name = mapped ? lane.Label : cue.ScanCode == 0
                    ? MainWindow.MidiLabel(cue.MidiNote) : PhysicalKey.Label(cue.ScanCode);
                label = new FormattedText(name, CultureInfo.CurrentUICulture, FlowDirection.LeftToRight,
                    LabelFont, name.Length > 3 ? 11 : 14, (Brush)FindResource("Ink"), dpi);
                _labels.Add(id, label);
            }

            double low = main ? 0 : split;
            double high = main ? split : width;
            double position = (cue.MidiNote - _baseNote - PianoInput.LowestOffset + .5) / PianoInput.FullKeyCount;
            double x = mapped ? lane.X : low + Math.Clamp(position, .04, .96) * (high - low);
            double w = Math.Min(high - low, Math.Max(Math.Clamp(width / 36, 21, 28), label.Width + 9));
            double top = Math.Max(0, line - ((double)cue.End - _frame) * (line / LookAhead));
            bool due = cue.Start <= _frame;
            Brush hand = main ? left : right;
            // Keep the timed bar on the real column. Only the text moves aside for overlaps.
            drawing.DrawRoundedRectangle(hand, null, new Rect(x - 5, top, 10, Math.Max(1, bottom - top)), 3, 3);
            double origin = _positions.GetValueOrDefault(cue, Math.Clamp(x - w / 2, low, high - w));
            var badge = new Rect(origin, bottom - 20, w, 20);
            if (!Place(ref badge, low, high)) continue;
            _nextPositions[cue] = badge.X;
            _badges.Add((badge, label, hand, due));
            if (x < badge.Left || x > badge.Right)
                drawing.DrawRectangle(hand, null, new Rect(Math.Min(x, badge.X + w / 2), bottom - 4,
                    Math.Abs(x - badge.X - w / 2), 2));
        }
        (_positions, _nextPositions) = (_nextPositions, _positions);
        foreach (var (badge, label, hand, due) in _badges)
        {
            drawing.DrawRoundedRectangle(hand, due ? Strike : null, badge, 4, 4);
            drawing.DrawText(label, new Point(badge.X + (badge.Width - label.Width) / 2,
                badge.Y + (badge.Height - label.Height) / 2));
        }
    }

    private bool Place(ref Rect block, double low, double high)
    {
        double origin = block.X;
        double left = origin, right = origin;
        for (int attempt = 0; attempt <= _badges.Count; attempt++)
        {
            bool leftFree = left >= low, rightFree = right + block.Width <= high;
            if (!leftFree && !rightFree) return false;
            foreach (var entry in _badges)
            {
                Rect other = entry.Bounds;
                if (other.Top > block.Bottom || other.Bottom < block.Top) continue;
                if (left + block.Width >= other.Left && left <= other.Right)
                {
                    left = other.Left - block.Width - 2;
                    leftFree = false;
                }
                if (right + block.Width >= other.Left && right <= other.Right)
                {
                    right = other.Right + 2;
                    rightFree = false;
                }
            }
            if (!leftFree && !rightFree) continue;
            block.X = leftFree && (!rightFree || origin - left <= right - origin) ? left : right;
            return true;
        }
        return false;
    }

    private static Pen Line(byte red, byte green, byte blue, double thickness)
    {
        var pen = new Pen(new SolidColorBrush(Color.FromRgb(red, green, blue)), thickness);
        pen.Freeze();
        return pen;
    }
}

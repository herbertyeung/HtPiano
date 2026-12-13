namespace HtPiano.Tests;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        Action[] suites = [PianoInputTests.Run, TakeFileTests.Run, TakeSessionTests.Run,
            AudioCommandQueueTests.Run, ReplayStateTests.Run, PracticeGuideTests.Run, PlaybackTests.Run];
        if (args is ["--desktop"]) suites = [.. suites, DesktopTests.Run];
        int failures = 0;
        foreach (var run in suites)
        {
            string name = run.Method.DeclaringType!.Name;
            try
            {
                run();
                Console.WriteLine($"PASS {name}");
            }
            catch (Exception error)
            {
                Console.Error.WriteLine($"FAIL {name}: {error}");
                failures++;
            }
        }
        return failures == 0 ? 0 : 1;
    }
}

internal static class TestAssert
{
    public static void True(bool condition, string? message = null)
    {
        if (!condition) throw new InvalidOperationException(message ?? "Assertion failed.");
    }

    public static void Equal<T>(T expected, T actual, string? message = null)
    {
        if (!EqualityComparer<T>.Default.Equals(expected, actual))
            throw new InvalidOperationException($"{message} Expected {expected}, got {actual}.");
    }

    public static T Throws<T>(Action action) where T : Exception
    {
        try { action(); }
        catch (T expected) { return expected; }
        throw new InvalidOperationException($"Expected {typeof(T).Name}.");
    }
}

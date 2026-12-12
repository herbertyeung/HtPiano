namespace HtPiano.Tests;

internal static class PianoInputTests
{
    internal static void Run()
    {
        var commands = new List<NoteCommand>();
        var input = new PianoInput(commands.Add);
        var faces = new List<bool>();
        input.KeyFaceChanged += (_, down, _) => faces.Add(down);
        var keyboard = new InputSource(InputKind.Keyboard, 0x10);
        var mouse = new InputSource(InputKind.Mouse, 0x10);
        input.Press(keyboard, 0);
        input.Press(mouse, 0);
        input.Release(keyboard);
        TestAssert.Equal(NoteState.Held, input.State(0));
        TestAssert.Equal(1, commands.Count);
        TestAssert.Equal(1, faces.Count);

        input.SustainDown();
        input.Release(mouse);
        TestAssert.Equal(NoteState.Sustained, input.State(0));
        TestAssert.True(faces.SequenceEqual([true, false]));
        input.Press(keyboard, 0, accent: true);
        input.SustainUp();
        TestAssert.Equal(2, commands.Count);
        TestAssert.Equal(new NoteCommand(NoteCommandKind.On, 60, PlayingZone.Main, 98), commands[1]);
        input.Release(keyboard);
        TestAssert.Equal(new NoteCommand(NoteCommandKind.Off, 60), commands[2]);

        var pad = new InputSource(InputKind.Keyboard, 0x4F, PlayingZone.Right);
        input.Press(keyboard, 0);
        input.Press(pad, 0);
        input.ResetZone(PlayingZone.Main);
        TestAssert.Equal(NoteState.Held, input.State(0));
        TestAssert.True(!input.Release(keyboard) && input.Release(pad));
        TestAssert.Equal(new NoteCommand(NoteCommandKind.Off, 60, PlayingZone.Right), commands[^1]);
        TestAssert.Equal(NoteState.Idle, input.State(0));
    }
}

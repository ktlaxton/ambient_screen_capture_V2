using AmbientFx.Bridge;
using AmbientFx.Models;
using AmbientFx.Services;
using Moq;
using Xunit;

namespace AmbientFx.Engine.Tests.Coordinator;

/// <summary>
/// The shared scene era (Epic 11, FR1/FR2/FR12): every effect window's windowConfig carries where
/// its monitor sits inside the desktop-wide scene, plus the seed and epoch that let replicated
/// simulations agree. The era changes on a topology change and MUST survive a source-monitor
/// switch — the rule that keeps scene state from resetting when the user just re-points capture.
/// </summary>
public sealed class SceneEraTests
{
    private const string D1 = CoordinatorHarness.Display1; // 0,0 1920x1080 primary
    private const string D2 = CoordinatorHarness.Display2; // -1920,0 1920x1080
    private const string D3 = CoordinatorHarness.Display3; // 1920,0 1920x1080

    /// <summary>Harness default topology spans -1920..3840 horizontally, one row tall.</summary>
    private static (int X, int Y, int W, int H) ExpectedBounds => (-1920, 0, 5760, 1080);

    private static CoordinatorHarness EnabledHarness()
    {
        var h = new CoordinatorHarness();
        h.InitialSettings.IsEnabled = true;
        h.InitialSettings.SourceMonitorId = D1;
        h.InitialSettings.TargetMonitorIds = new List<string> { D2, D3 };
        return h;
    }

    private static WindowConfigPayload ConfigFor(CoordinatorHarness h, string monitorId) =>
        h.Syncs.Last().Single(s => s.Monitor.Id == monitorId).Config;

    [Fact]
    public async Task WindowConfig_CarriesTheSceneBoundsAndThisMonitorsViewport()
    {
        var h = EnabledHarness();
        await h.StartAsync();

        var d2 = ConfigFor(h, D2);
        var scene = Assert.IsType<ScenePayload>(d2.Scene);

        Assert.Equal(ExpectedBounds, (scene.Bounds.X, scene.Bounds.Y, scene.Bounds.Width, scene.Bounds.Height));
        // D2 is the left monitor: its viewport is its own rect inside those bounds.
        Assert.Equal((-1920, 0, 1920, 1080), (scene.Viewport.X, scene.Viewport.Y, scene.Viewport.Width, scene.Viewport.Height));
    }

    [Fact]
    public async Task WindowConfig_EveryWindowSharesOneSceneAndOneEra()
    {
        var h = EnabledHarness();
        await h.StartAsync();

        var a = ConfigFor(h, D2).Scene!;
        var b = ConfigFor(h, D3).Scene!;

        // Same scene space, same era — different viewports. This is what makes the windows agree.
        Assert.Equal(
            (a.Bounds.X, a.Bounds.Y, a.Bounds.Width, a.Bounds.Height),
            (b.Bounds.X, b.Bounds.Y, b.Bounds.Width, b.Bounds.Height));
        Assert.Equal(a.Seed, b.Seed);
        Assert.Equal(a.Epoch, b.Epoch);
        Assert.NotEqual(
            (a.Viewport.X, a.Viewport.Width),
            (b.Viewport.X, b.Viewport.Width));
    }

    [Fact]
    public async Task Seed_IsNonZero_SoZeroAlwaysMeansUnset()
    {
        var h = EnabledHarness();
        await h.StartAsync();

        Assert.NotEqual(0u, ConfigFor(h, D2).Scene!.Seed);
    }

    [Fact]
    public async Task SourceMonitorSwitch_PreservesSeedAndEpoch_SoSceneStateSurvivesIt()
    {
        // FR12: scene state may reset on a topology change, but a source switch must NOT reset it.
        var h = EnabledHarness();
        h.InitialSettings.TargetMonitorIds = new List<string> { D2, D3 };
        await h.StartAsync();

        var before = ConfigFor(h, D2).Scene!;
        uint seedBefore = before.Seed;
        double epochBefore = before.Epoch;

        // Re-point capture at D3; D2 stays a target and gets a fresh windowConfig.
        h.Send(CommandTypes.SetSourceMonitor, new { monitorId = D3 });

        var after = ConfigFor(h, D2).Scene!;
        Assert.Equal(seedBefore, after.Seed);
        Assert.Equal(epochBefore, after.Epoch);
        // Sanity: the switch really did happen (the relation flipped for this window).
        Assert.Equal(D3, ConfigFor(h, D2).Source?.Id);
    }

    /// <summary>
    /// Drives the epoch to a non-zero value the only way it can happen: frames must be flowing
    /// (so the coordinator has seen a FramePayload.T) and then a topology change must begin a new
    /// era from that timestamp. Without this, every epoch in a test is 0 and assertions about
    /// preserving it are vacuous.
    /// </summary>
    private static void GiveTheEraANonZeroEpoch(CoordinatorHarness h, double frameMs = 5000)
    {
        UiApp.EnsureRunning(); // the topology change marshals through Application.Current.Dispatcher

        h.Processing.Raise(p => p.FrameReady += null,
            new AmbientFx.Processing.FrameReadyEventArgs { Frame = new FramePayload { T = frameMs } });
        h.MonitorDetection.Raise(m => m.MonitorsChanged += null, EventArgs.Empty);

        CoordinatorHarness.WaitUntil(
            () => ConfigFor(h, D2).Scene!.Epoch == frameMs,
            because: "a topology change must begin the new era at the latest frame timestamp");
    }

    [Fact]
    public async Task SourceSwitchToAMissingMonitor_LeavesTheEraAlone()
    {
        // The dangerous variant of the rule: switching to an id that does not exist disables the
        // pipeline (StopPipeline). That path must not mutate seed/epoch, or a mere source switch
        // would reset scene state for windows that are still up (FR12).
        var h = EnabledHarness();
        await h.StartAsync();
        GiveTheEraANonZeroEpoch(h); // otherwise "epoch preserved" would be 0 == 0

        var before = ConfigFor(h, D2).Scene!;
        Assert.Equal(5000d, before.Epoch);
        h.ClearRecordings();

        h.Send(CommandTypes.SetSourceMonitor, new { monitorId = @"\\.\NOPE" });

        // Whatever got pushed for D2 on the way down must carry the untouched era.
        var pushed = h.EffectPosts
            .Where(p => p.MonitorId == D2 && p.Type == MessageTypes.WindowConfig)
            .Select(p => ((WindowConfigPayload)p.Payload).Scene)
            .Where(s => s is not null)
            .ToArray();

        foreach (var scene in pushed)
        {
            Assert.Equal(before.Seed, scene!.Seed);
            Assert.Equal(before.Epoch, scene.Epoch);
        }
    }

    [Fact]
    public async Task DisableThenEnable_RebasesTheEpochToZero_MatchingTheRestartedFrameClock()
    {
        // FramePayload.T comes from a Stopwatch that restarts at 0 on a genuine pipeline start,
        // so the epoch must return to 0 with it — otherwise sceneTime would go negative.
        var h = EnabledHarness();
        await h.StartAsync();
        GiveTheEraANonZeroEpoch(h); // start from a real era so reaching 0 means something

        uint seedBefore = ConfigFor(h, D2).Scene!.Seed;
        Assert.Equal(5000d, ConfigFor(h, D2).Scene!.Epoch);

        h.Send(CommandTypes.SetEnabled, new { enabled = false });
        h.Send(CommandTypes.SetEnabled, new { enabled = true });

        var scene = ConfigFor(h, D2).Scene!;
        Assert.Equal(0d, scene.Epoch);             // rebased with the restarted frame clock
        Assert.Equal(seedBefore, scene.Seed);      // the seed tracks geometry, not the clock
    }

    [Fact]
    public async Task SourceSwitch_WhileFramesFlow_PreservesANonZeroEra()
    {
        // The regression guard with teeth: with a real (non-zero) epoch in play, the pre-fix code
        // — which rebased inside StopPipeline — could not keep this value across a source switch.
        var h = EnabledHarness();
        await h.StartAsync();
        GiveTheEraANonZeroEpoch(h);

        var before = ConfigFor(h, D2).Scene!;
        Assert.Equal(5000d, before.Epoch);

        h.Send(CommandTypes.SetSourceMonitor, new { monitorId = D3 });

        var after = ConfigFor(h, D2).Scene!;
        Assert.Equal(5000d, after.Epoch);
        Assert.Equal(before.Seed, after.Seed);
    }

    [Fact]
    public async Task TopologyChange_StartsANewEra_AndRecomputesBounds()
    {
        UiApp.EnsureRunning(); // OnMonitorsChanged marshals through Application.Current.Dispatcher

        var h = EnabledHarness();
        await h.StartAsync();

        uint seedBefore = ConfigFor(h, D2).Scene!.Seed;

        // Widen the desk: D3 moves out to 3840 and a 4th monitor appears below.
        h.MonitorDetection.Setup(m => m.GetMonitors()).Returns(() => new List<MonitorInfo>
        {
            new() { Id = D1, Name = "Primary", X = 0, Y = 0, Width = 1920, Height = 1080, IsPrimary = true },
            new() { Id = D2, Name = "Left", X = -1920, Y = 0, Width = 1920, Height = 1080 },
            new() { Id = D3, Name = "Right", X = 1920, Y = 0, Width = 1920, Height = 1080 },
            new() { Id = @"\\.\DISPLAY4", Name = "Below", X = 0, Y = 1080, Width = 1920, Height = 1080 },
        });
        h.MonitorDetection.Raise(m => m.MonitorsChanged += null, EventArgs.Empty);

        CoordinatorHarness.WaitUntil(
            () => ConfigFor(h, D2).Scene!.Bounds.Height == 2160,
            because: "the new row must widen the scene bounds for every window");

        var after = ConfigFor(h, D2).Scene!;
        Assert.Equal((-1920, 0, 5760, 2160), (after.Bounds.X, after.Bounds.Y, after.Bounds.Width, after.Bounds.Height));
        Assert.NotEqual(seedBefore, after.Seed); // new era => new seed
    }

    [Fact]
    public async Task TopologyChange_ReSeeds_EvenWhenThisWindowsOwnRectIsUnchanged()
    {
        // The regression this guards: a monitor appearing elsewhere on the desk changes the scene
        // for everyone. If the era did not change, D2 would keep sampling a stale desktop while
        // its own rect (and the source's) looked identical.
        UiApp.EnsureRunning();

        var h = EnabledHarness();
        await h.StartAsync();

        var before = ConfigFor(h, D2).Scene!;
        Assert.Equal(1080, before.Bounds.Height);

        h.MonitorDetection.Setup(m => m.GetMonitors()).Returns(() => new List<MonitorInfo>
        {
            new() { Id = D1, Name = "Primary", X = 0, Y = 0, Width = 1920, Height = 1080, IsPrimary = true },
            new() { Id = D2, Name = "Left", X = -1920, Y = 0, Width = 1920, Height = 1080 },
            new() { Id = D3, Name = "Right", X = 1920, Y = 0, Width = 1920, Height = 1080 },
            new() { Id = @"\\.\DISPLAY4", Name = "FarRight", X = 3840, Y = 0, Width = 1920, Height = 1080 },
        });
        h.MonitorDetection.Raise(m => m.MonitorsChanged += null, EventArgs.Empty);

        CoordinatorHarness.WaitUntil(
            () => ConfigFor(h, D2).Scene!.Bounds.Width == 7680,
            because: "the scene must grow even though D2's own rect never moved");

        var after = ConfigFor(h, D2).Scene!;
        Assert.Equal((-1920, 0, 1920, 1080), (after.Viewport.X, after.Viewport.Y, after.Viewport.Width, after.Viewport.Height));
        Assert.NotEqual(before.Seed, after.Seed);
    }

    [Fact]
    public async Task Scene_SurvivesSerializationAsCamelCaseJson()
    {
        var h = EnabledHarness();
        await h.StartAsync();

        string json = BridgeJson.Serialize(ConfigFor(h, D2));

        Assert.Contains("\"scene\":", json);
        Assert.Contains("\"bounds\":", json);
        Assert.Contains("\"viewport\":", json);
        Assert.Contains("\"seed\":", json);
        Assert.Contains("\"epoch\":", json);

        var round = BridgeJson.Deserialize<WindowConfigPayload>(json);
        Assert.NotNull(round!.Scene);
        Assert.Equal(ExpectedBounds,
            (round.Scene!.Bounds.X, round.Scene.Bounds.Y, round.Scene.Bounds.Width, round.Scene.Bounds.Height));
    }
}

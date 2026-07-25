using AmbientFx.Models;
using AmbientFx.Services;
using Xunit;

namespace AmbientFx.Engine.Tests.Signal;

/// <summary>
/// SceneLayout (Epic 11, FR1/FR2): the scene's coordinate space is the union of every active
/// monitor. Covers the curated topologies the product must support — negative origins, gaps,
/// portrait, mixed sizes — plus the degenerate inputs a layout helper must survive (NFR5).
/// </summary>
public class SceneLayoutTests
{
    private static MonitorInfo M(int x, int y, int w, int h, string id = "M") =>
        new() { Id = id, Name = id, X = x, Y = y, Width = w, Height = h };

    [Fact]
    public void ComputeBounds_SingleMonitor_IsThatMonitor()
    {
        var bounds = SceneLayout.ComputeBounds(new[] { M(0, 0, 2560, 1440) });

        Assert.Equal((0, 0, 2560, 1440), (bounds.X, bounds.Y, bounds.Width, bounds.Height));
    }

    [Fact]
    public void ComputeBounds_SingleMonitor_EqualsItsOwnViewport_SoTheSceneIsIdentity()
    {
        var monitor = M(0, 0, 1920, 1080);

        var bounds = SceneLayout.ComputeBounds(new[] { monitor });
        var viewport = SceneLayout.RectOf(monitor);

        // FR4: one monitor => bounds == viewport => the web side's identity transform.
        Assert.Equal((bounds.X, bounds.Y, bounds.Width, bounds.Height),
            (viewport.X, viewport.Y, viewport.Width, viewport.Height));
    }

    [Fact]
    public void ComputeBounds_ThreeWide_SpansAllThree()
    {
        var bounds = SceneLayout.ComputeBounds(new[]
        {
            M(0, 0, 1920, 1080, "c"),
            M(-1920, 0, 1920, 1080, "l"),
            M(1920, 0, 1920, 1080, "r"),
        });

        // Negative origin preserved — the scene does not get shifted to (0,0).
        Assert.Equal((-1920, 0, 5760, 1080), (bounds.X, bounds.Y, bounds.Width, bounds.Height));
    }

    [Fact]
    public void ComputeBounds_GappedLayout_IncludesTheGap()
    {
        // Two 1920-wide monitors with a 200px hole between them (FR3: content passes behind it).
        var bounds = SceneLayout.ComputeBounds(new[] { M(0, 0, 1920, 1080, "a"), M(2120, 0, 1920, 1080, "b") });

        Assert.Equal((0, 0, 4040, 1080), (bounds.X, bounds.Y, bounds.Width, bounds.Height));
    }

    [Fact]
    public void ComputeBounds_VerticalStack_SpansBothRows()
    {
        var bounds = SceneLayout.ComputeBounds(new[] { M(0, 0, 1920, 1080, "top"), M(0, 1080, 1920, 1080, "bottom") });

        Assert.Equal((0, 0, 1920, 2160), (bounds.X, bounds.Y, bounds.Width, bounds.Height));
    }

    [Fact]
    public void ComputeBounds_PortraitFlanked_UsesTheTallestExtent()
    {
        var bounds = SceneLayout.ComputeBounds(new[]
        {
            M(0, 0, 2560, 1440, "center"),
            M(-1080, -240, 1080, 1920, "portraitLeft"),   // taller than the center, starts higher
        });

        Assert.Equal((-1080, -240, 3640, 1920), (bounds.X, bounds.Y, bounds.Width, bounds.Height));
    }

    [Fact]
    public void ComputeBounds_MixedResolutions_UsesRawDeviceRects()
    {
        var bounds = SceneLayout.ComputeBounds(new[]
        {
            M(0, 0, 3840, 2160, "4k"),
            M(3840, 0, 1920, 1080, "1080p"),
        });

        Assert.Equal((0, 0, 5760, 2160), (bounds.X, bounds.Y, bounds.Width, bounds.Height));
    }

    [Fact]
    public void ComputeBounds_MixedDpi_UsesTheDeviceRectsWindowsReports()
    {
        // A 150%-scaled 4K panel beside a 100% 1080p one: Windows reports each monitor's rect in
        // the shared virtual-desktop space already, so the union is plain arithmetic — the scene
        // never needs to know the scale factors (PRD A2: logical coordinates are v1's truth).
        var bounds = SceneLayout.ComputeBounds(new[]
        {
            M(0, 0, 2560, 1440, "4k@150"),   // 3840x2160 panel at 150% => 2560x1440 logical
            M(2560, 360, 1920, 1080, "1080p@100"),
        });

        Assert.Equal((0, 0, 4480, 1440), (bounds.X, bounds.Y, bounds.Width, bounds.Height));
    }

    [Fact]
    public void ComputeBounds_DiagonalCorners_CoversBothRects()
    {
        var bounds = SceneLayout.ComputeBounds(new[]
        {
            M(0, 0, 1920, 1080, "a"),
            M(1920, -1080, 1920, 1080, "b"), // up and to the right
        });

        Assert.Equal((0, -1080, 3840, 2160), (bounds.X, bounds.Y, bounds.Width, bounds.Height));
    }

    [Fact]
    public void ComputeBounds_SixGrid_SpansTheWholeWall()
    {
        var monitors = new List<MonitorInfo>();
        for (int row = 0; row < 2; row++)
        {
            for (int col = 0; col < 3; col++)
            {
                monitors.Add(M(col * 1920, row * 1080, 1920, 1080, $"{row}-{col}"));
            }
        }

        var bounds = SceneLayout.ComputeBounds(monitors);

        Assert.Equal((0, 0, 5760, 2160), (bounds.X, bounds.Y, bounds.Width, bounds.Height));
    }

    [Fact]
    public void ComputeBounds_IgnoresZeroAreaMonitors()
    {
        var bounds = SceneLayout.ComputeBounds(new[]
        {
            M(0, 0, 1920, 1080, "real"),
            M(9000, 9000, 0, 0, "degenerate"),
        });

        Assert.Equal((0, 0, 1920, 1080), (bounds.X, bounds.Y, bounds.Width, bounds.Height));
    }

    [Fact]
    public void ComputeBounds_EmptyOrNull_IsAZeroRect()
    {
        foreach (var bounds in new[] { SceneLayout.ComputeBounds(null), SceneLayout.ComputeBounds(Array.Empty<MonitorInfo>()) })
        {
            Assert.Equal((0, 0, 0, 0), (bounds.X, bounds.Y, bounds.Width, bounds.Height));
        }
    }

    [Fact]
    public void ComputeBounds_AllDegenerate_IsAZeroRect()
    {
        var bounds = SceneLayout.ComputeBounds(new[] { M(5, 5, 0, 100, "a"), M(7, 7, 100, 0, "b") });

        Assert.Equal((0, 0, 0, 0), (bounds.X, bounds.Y, bounds.Width, bounds.Height));
    }

    [Fact]
    public void RectOf_Null_IsAZeroRect()
    {
        var rect = SceneLayout.RectOf(null);

        Assert.Equal((0, 0, 0, 0), (rect.X, rect.Y, rect.Width, rect.Height));
    }

    [Fact]
    public void RectOf_NegativeExtents_AreClampedToZero()
    {
        var rect = SceneLayout.RectOf(M(10, 20, -5, -5));

        Assert.Equal((10, 20, 0, 0), (rect.X, rect.Y, rect.Width, rect.Height));
    }
}

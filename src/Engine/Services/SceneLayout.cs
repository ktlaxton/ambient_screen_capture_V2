using AmbientFx.Bridge;
using AmbientFx.Models;

namespace AmbientFx.Services;

/// <summary>
/// Pure helper that derives the shared desktop-space scene (Epic 11, FR1/FR2): the scene's
/// coordinate space is the union of every active monitor, and each window's viewport is its
/// own monitor rect inside that union. Companion to <see cref="MonitorLayout"/>, which answers
/// the per-pair relation question; this one answers "where is everything, together".
///
/// Stateless, thread-safe, no OS dependencies. Coordinates are virtual-desktop device pixels
/// with Y growing downward; negative origins are normal (a monitor left of / above the primary).
/// </summary>
public static class SceneLayout
{
    /// <summary>
    /// The union of all positive-area monitors. Zero-area entries are ignored so one bad
    /// enumeration cannot stretch the scene; an empty or all-degenerate set yields a zero rect
    /// (the web side treats that as "no scene" and falls back to identity).
    /// </summary>
    public static SceneRect ComputeBounds(IReadOnlyList<MonitorInfo>? monitors)
    {
        if (monitors is null || monitors.Count == 0)
        {
            return new SceneRect();
        }

        bool any = false;
        int left = 0, top = 0, right = 0, bottom = 0;

        foreach (var m in monitors)
        {
            // Defensive: a layout helper must never take the host down (NFR5).
            if (m is null || m.Width <= 0 || m.Height <= 0)
            {
                continue;
            }

            if (!any)
            {
                left = m.X;
                top = m.Y;
                right = m.X + m.Width;
                bottom = m.Y + m.Height;
                any = true;
                continue;
            }

            left = Math.Min(left, m.X);
            top = Math.Min(top, m.Y);
            right = Math.Max(right, m.X + m.Width);
            bottom = Math.Max(bottom, m.Y + m.Height);
        }

        return any
            ? new SceneRect { X = left, Y = top, Width = right - left, Height = bottom - top }
            : new SceneRect();
    }

    /// <summary>This monitor's rect as a scene viewport. Null/degenerate input yields a zero rect.</summary>
    public static SceneRect RectOf(MonitorInfo? monitor) =>
        monitor is null
            ? new SceneRect()
            : new SceneRect
            {
                X = monitor.X,
                Y = monitor.Y,
                Width = Math.Max(monitor.Width, 0),
                Height = Math.Max(monitor.Height, 0),
            };
}

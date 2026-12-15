// A7Box Screen Adapter
// Thin wrapper over xcap::Monitor preserving the logical-coordinate semantics
// the app was built on (formerly provided by the screenshots crate):
// - x/y/width/height are logical pixels on all platforms
//   (xcap reports physical pixels on Windows)
// - capture_area takes logical coords relative to the screen origin and
//   returns a physical-pixel image; out-of-bounds regions are clamped
//   (xcap rejects them with an error instead)

use image::RgbaImage;
use xcap::Monitor;

#[derive(Clone)]
pub struct Screen {
    monitor: Monitor,
    pub id: u32,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f32,
}

impl Screen {
    pub fn all() -> Result<Vec<Screen>, String> {
        let monitors = Monitor::all().map_err(|e| format!("Failed to get monitors: {}", e))?;
        monitors.into_iter().map(Screen::wrap).collect()
    }

    pub fn from_point(x: i32, y: i32) -> Result<Screen, String> {
        let monitor =
            Monitor::from_point(x, y).map_err(|e| format!("Failed to get monitor: {}", e))?;
        Screen::wrap(monitor)
    }

    fn wrap(monitor: Monitor) -> Result<Screen, String> {
        let err = |e: xcap::XCapError| format!("Failed to read monitor info: {}", e);
        let id = monitor.id().map_err(err)?;
        let scale_factor = monitor.scale_factor().map_err(err)?;
        let px = monitor.x().map_err(err)?;
        let py = monitor.y().map_err(err)?;
        let pw = monitor.width().map_err(err)?;
        let ph = monitor.height().map_err(err)?;

        // xcap reports physical pixels on Windows; normalize to logical pixels
        // to match the former screenshots crate semantics.
        #[cfg(target_os = "windows")]
        let (x, y, width, height) =
            physical_to_logical(px, py, pw, ph, scale_factor as f64);
        #[cfg(not(target_os = "windows"))]
        let (x, y, width, height) = (px, py, pw, ph);

        Ok(Screen { monitor, id, x, y, width, height, scale_factor })
    }

    /// Capture the full screen (physical-pixel image)
    pub fn capture(&self) -> Result<RgbaImage, String> {
        self.monitor
            .capture_image()
            .map_err(|e| format!("Screenshot failed: {}", e))
    }

    /// Capture a region in logical coords relative to the screen origin.
    /// Returns a physical-pixel image. The region is clamped to screen bounds.
    pub fn capture_area(&self, x: i32, y: i32, width: u32, height: u32) -> Result<RgbaImage, String> {
        // xcap capture_region expects physical pixels on Windows, logical elsewhere.
        #[cfg(target_os = "windows")]
        let (scale, bound_w, bound_h) = {
            let s = if self.scale_factor > 0.0 { self.scale_factor as f64 } else { 1.0 };
            (
                s,
                self.monitor.width().unwrap_or(self.width),
                self.monitor.height().unwrap_or(self.height),
            )
        };
        #[cfg(not(target_os = "windows"))]
        let (scale, bound_w, bound_h) = (1.0f64, self.width, self.height);

        let (px, py, pw, ph) =
            logical_region_to_physical(x, y, width, height, scale, bound_w, bound_h)?;

        self.monitor
            .capture_region(px, py, pw, ph)
            .map_err(|e| format!("Region capture failed: {}", e))
    }
}

/// Convert physical monitor geometry to logical pixels (Windows normalization).
fn physical_to_logical(px: i32, py: i32, pw: u32, ph: u32, scale: f64) -> (i32, i32, u32, u32) {
    let s = if scale > 0.0 { scale } else { 1.0 };
    (
        (px as f64 / s).round() as i32,
        (py as f64 / s).round() as i32,
        (pw as f64 / s).round() as u32,
        (ph as f64 / s).round() as u32,
    )
}

/// Map a logical region to physical capture coordinates, clamped to bounds
/// (xcap errors on out-of-bounds regions instead of clamping).
fn logical_region_to_physical(
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    scale: f64,
    bound_w: u32,
    bound_h: u32,
) -> Result<(u32, u32, u32, u32), String> {
    let s = if scale > 0.0 { scale } else { 1.0 };
    let px = ((x.max(0) as f64) * s).round() as u32;
    let py = ((y.max(0) as f64) * s).round() as u32;
    let mut pw = ((width as f64) * s).round() as u32;
    let mut ph = ((height as f64) * s).round() as u32;

    if px >= bound_w || py >= bound_h {
        return Err("Capture region is outside the screen".to_string());
    }
    pw = pw.min(bound_w - px).max(1);
    ph = ph.min(bound_h - py).max(1);
    Ok((px, py, pw, ph))
}

#[cfg(test)]
mod tests {
    use super::*;

    // --- Coordinate math (covers display scalings not present on this machine) ---

    #[test]
    fn physical_to_logical_at_100_percent() {
        assert_eq!(physical_to_logical(0, 0, 1920, 1080, 1.0), (0, 0, 1920, 1080));
    }

    #[test]
    fn physical_to_logical_at_125_percent() {
        assert_eq!(physical_to_logical(0, 0, 1920, 1080, 1.25), (0, 0, 1536, 864));
    }

    #[test]
    fn physical_to_logical_at_150_percent_rounds() {
        // 2560 / 1.5 = 1706.67 -> 1707
        assert_eq!(physical_to_logical(2560, 0, 2560, 1440, 1.5), (1707, 0, 1707, 960));
    }

    #[test]
    fn physical_to_logical_at_200_percent_secondary_monitor() {
        assert_eq!(physical_to_logical(3840, 0, 3840, 2160, 2.0), (1920, 0, 1920, 1080));
    }

    #[test]
    fn physical_to_logical_zero_scale_falls_back_to_one() {
        assert_eq!(physical_to_logical(0, 0, 1920, 1080, 0.0), (0, 0, 1920, 1080));
    }

    #[test]
    fn region_scales_with_display() {
        assert_eq!(
            logical_region_to_physical(10, 20, 100, 50, 1.5, 2560, 1440).unwrap(),
            (15, 30, 150, 75)
        );
        assert_eq!(
            logical_region_to_physical(10, 20, 100, 50, 1.0, 1920, 1080).unwrap(),
            (10, 20, 100, 50)
        );
    }

    #[test]
    fn region_negative_origin_is_clamped() {
        assert_eq!(
            logical_region_to_physical(-10, -5, 50, 50, 1.5, 2560, 1440).unwrap(),
            (0, 0, 75, 75)
        );
    }

    #[test]
    fn region_overflow_is_clamped_to_bounds() {
        // 1 logical pixel left at the right/bottom edge -> scale physical pixels
        assert_eq!(
            logical_region_to_physical(1919, 1079, 500, 500, 1.0, 1920, 1080).unwrap(),
            (1919, 1079, 1, 1)
        );
        assert_eq!(
            logical_region_to_physical(1706, 959, 500, 500, 1.5, 2560, 1440).unwrap(),
            (2559, 1439, 1, 1)
        );
    }

    #[test]
    fn region_fully_outside_errors() {
        assert!(logical_region_to_physical(1920, 0, 10, 10, 1.0, 1920, 1080).is_err());
        assert!(logical_region_to_physical(0, 1080, 10, 10, 1.0, 1920, 1080).is_err());
    }

    #[test]
    fn single_pixel_region_at_fractional_scale() {
        // 1 logical pixel at 125% rounds to 1 physical pixel, never 0
        assert_eq!(
            logical_region_to_physical(5, 5, 1, 1, 1.25, 2400, 1350).unwrap(),
            (6, 6, 1, 1)
        );
    }

    // --- Live capture tests (require a real display; run on dev machines) ---

    #[test]
    fn live_monitor_enumeration_is_sane() {
        let screens = Screen::all().expect("enumerate monitors");
        assert!(!screens.is_empty());
        for s in &screens {
            assert!(s.width > 0 && s.height > 0);
            assert!(s.scale_factor > 0.0);
        }
    }

    #[test]
    fn live_full_capture_has_physical_size() {
        let screens = Screen::all().unwrap();
        let s = &screens[0];
        let img = s.capture().expect("full capture");
        let expected_w = (s.width as f64 * s.scale_factor as f64).round() as i64;
        let expected_h = (s.height as f64 * s.scale_factor as f64).round() as i64;
        assert!((img.width() as i64 - expected_w).abs() <= 1);
        assert!((img.height() as i64 - expected_h).abs() <= 1);
    }

    #[test]
    fn live_full_area_matches_full_capture() {
        let screens = Screen::all().unwrap();
        let s = &screens[0];
        let area = s.capture_area(0, 0, s.width, s.height).expect("full area");
        let full = s.capture().unwrap();
        assert_eq!((area.width(), area.height()), (full.width(), full.height()));
    }

    #[test]
    fn live_single_pixel_capture() {
        let screens = Screen::all().unwrap();
        let s = &screens[0];
        let img = s.capture_area(5, 5, 1, 1).expect("1px capture");
        let expected = ((s.scale_factor as f64).round() as u32).max(1);
        assert_eq!(img.width(), expected);
        assert_eq!(img.height(), expected);
    }

    #[test]
    fn live_edge_region_is_clamped_not_error() {
        let screens = Screen::all().unwrap();
        let s = &screens[0];
        let img = s
            .capture_area(s.width as i32 - 1, s.height as i32 - 1, 500, 500)
            .expect("clamped edge capture");
        assert!(img.width() >= 1 && img.width() <= 500 * s.scale_factor.ceil() as u32);
        assert!(img.height() >= 1 && img.height() <= 500 * s.scale_factor.ceil() as u32);
    }

    #[test]
    fn live_negative_origin_is_clamped() {
        let screens = Screen::all().unwrap();
        let s = &screens[0];
        assert!(s.capture_area(-10, -10, 50, 50).is_ok());
    }

    #[test]
    fn live_outside_region_errors() {
        let screens = Screen::all().unwrap();
        let s = &screens[0];
        assert!(s.capture_area(s.width as i32 + 100, 0, 10, 10).is_err());
    }

    #[test]
    fn live_from_point_hits_expected_monitor() {
        let screens = Screen::all().unwrap();
        let s = &screens[0];
        let found = Screen::from_point(s.x + s.width as i32 / 2, s.y + s.height as i32 / 2)
            .expect("from_point");
        assert_eq!(found.id, s.id);
        assert_eq!((found.width, found.height), (s.width, s.height));
    }
}
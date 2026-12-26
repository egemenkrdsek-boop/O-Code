// Copyright (c) O Code. All rights reserved.
// Licensed under the MIT License. See License.txt in the project root for license information.

//! Motion keyframe interpolation, cubic-bezier easing and damped spring physics.

use ocode_json::JsonValue;

/// Easing curve for a keyframe transition.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Easing {
    Linear,
    EaseIn,
    EaseOut,
    EaseInOut,
    CubicBezier { x1: f64, y1: f64, x2: f64, y2: f64 },
}

impl Easing {
    pub fn evaluate(&self, t: f64) -> f64 {
        let t = t.clamp(0.0, 1.0);
        match *self {
            Easing::Linear => t,
            Easing::EaseIn => t * t * t,
            Easing::EaseOut => {
                let inv = 1.0 - t;
                1.0 - inv * inv * inv
            }
            Easing::EaseInOut => {
                if t < 0.5 {
                    4.0 * t * t * t
                } else {
                    let inv = -2.0 * t + 2.0;
                    1.0 - inv * inv * inv / 2.0
                }
            }
            Easing::CubicBezier { x1, y1, x2, y2 } => cubic_bezier(x1, y1, x2, y2, t),
        }
    }

    pub fn to_css(&self) -> String {
        match *self {
            Easing::Linear => "linear".to_owned(),
            Easing::EaseIn => "ease-in".to_owned(),
            Easing::EaseOut => "ease-out".to_owned(),
            Easing::EaseInOut => "ease-in-out".to_owned(),
            Easing::CubicBezier { x1, y1, x2, y2 } => {
                format!("cubic-bezier({:.2}, {:.2}, {:.2}, {:.2})", x1, y1, x2, y2)
            }
        }
    }
}

fn bezier_axis(a1: f64, a2: f64, s: f64) -> f64 {
    let inv = 1.0 - s;
    3.0 * inv * inv * s * a1 + 3.0 * inv * s * s * a2 + s * s * s
}

fn bezier_axis_derivative(a1: f64, a2: f64, s: f64) -> f64 {
    let inv = 1.0 - s;
    3.0 * inv * inv * a1 + 6.0 * inv * s * (a2 - a1) + 3.0 * s * s * (1.0 - a2)
}

fn cubic_bezier(x1: f64, y1: f64, x2: f64, y2: f64, target_x: f64) -> f64 {
    let x1 = x1.clamp(0.0, 1.0);
    let x2 = x2.clamp(0.0, 1.0);
    if target_x <= 0.0 {
        return 0.0;
    }
    if target_x >= 1.0 {
        return 1.0;
    }
    let mut s = target_x;
    for _ in 0..8 {
        let x = bezier_axis(x1, x2, s) - target_x;
        if x.abs() < 1e-7 {
            break;
        }
        let derivative = bezier_axis_derivative(x1, x2, s);
        if derivative.abs() < 1e-7 {
            break;
        }
        s = (s - x / derivative).clamp(0.0, 1.0);
    }
    let mut x = bezier_axis(x1, x2, s);
    if (x - target_x).abs() > 1e-5 {
        let mut low = 0.0f64;
        let mut high = 1.0f64;
        for _ in 0..40 {
            s = 0.5 * (low + high);
            x = bezier_axis(x1, x2, s);
            if (x - target_x).abs() < 1e-7 {
                break;
            }
            if x < target_x {
                low = s;
            } else {
                high = s;
            }
        }
    }
    bezier_axis(y1, y2, s)
}

/// A single keyframe. The `easing` on a keyframe is applied to the segment
/// arriving at that keyframe from the previous one.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Keyframe {
    pub time_ms: f64,
    pub value: f64,
    pub easing: Easing,
}

impl Keyframe {
    pub fn new(time_ms: f64, value: f64, easing: Easing) -> Self {
        Self {
            time_ms,
            value,
            easing,
        }
    }

    pub fn to_json(&self) -> JsonValue {
        JsonValue::object(vec![
            ("timeMs", JsonValue::Number(self.time_ms)),
            ("value", JsonValue::Number(self.value)),
            ("easing", JsonValue::str(self.easing.to_css())),
        ])
    }
}

/// An animated property track.
#[derive(Debug, Clone)]
pub struct Track {
    pub property: String,
    pub keyframes: Vec<Keyframe>,
}

impl Track {
    pub fn new(property: impl Into<String>, keyframes: Vec<Keyframe>) -> Self {
        Self {
            property: property.into(),
            keyframes,
        }
    }

    pub fn evaluate(&self, time_ms: f64) -> f64 {
        if self.keyframes.is_empty() {
            return 0.0;
        }
        let first = self.keyframes[0];
        if time_ms <= first.time_ms {
            return first.value;
        }
        let last = self.keyframes[self.keyframes.len() - 1];
        if time_ms >= last.time_ms {
            return last.value;
        }
        for pair in self.keyframes.windows(2) {
            let from = pair[0];
            let to = pair[1];
            if time_ms >= from.time_ms && time_ms <= to.time_ms {
                let span = to.time_ms - from.time_ms;
                if span <= 0.0 {
                    return to.value;
                }
                let local_t = ((time_ms - from.time_ms) / span).clamp(0.0, 1.0);
                let eased = to.easing.evaluate(local_t);
                return from.value + (to.value - from.value) * eased;
            }
        }
        last.value
    }

    pub fn to_json(&self) -> JsonValue {
        JsonValue::object(vec![
            ("property", JsonValue::str(self.property.clone())),
            (
                "keyframes",
                JsonValue::array(self.keyframes.iter().map(Keyframe::to_json)),
            ),
        ])
    }
}

/// Physical spring parameters for a damped harmonic oscillator.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SpringParams {
    pub stiffness: f64,
    pub damping: f64,
    pub mass: f64,
}

impl SpringParams {
    pub fn ui_default() -> Self {
        Self {
            stiffness: 180.0,
            damping: 16.0,
            mass: 1.0,
        }
    }

    pub fn bouncy() -> Self {
        Self {
            stiffness: 260.0,
            damping: 14.0,
            mass: 1.0,
        }
    }

    pub fn critical_damping(&self) -> f64 {
        2.0 * (self.stiffness.max(1e-6) * self.mass.max(1e-6)).sqrt()
    }

    pub fn damping_ratio(&self) -> f64 {
        self.damping / self.critical_damping()
    }

    pub fn to_json(&self) -> JsonValue {
        JsonValue::object(vec![
            ("stiffness", JsonValue::Number(self.stiffness)),
            ("damping", JsonValue::Number(self.damping)),
            ("mass", JsonValue::Number(self.mass)),
            (
                "dampingRatio",
                JsonValue::Number((self.damping_ratio() * 10_000.0).round() / 10_000.0),
            ),
        ])
    }
}

/// Evaluates a damped spring exactly (analytic solution) from `from` to `to`.
/// `initial_velocity` is in value-units per second.
pub fn spring_evaluate(
    params: SpringParams,
    from: f64,
    to: f64,
    time_ms: f64,
    initial_velocity: f64,
) -> f64 {
    let stiffness = params.stiffness.max(1e-6);
    let mass = params.mass.max(1e-6);
    let damping = params.damping.max(0.0);
    let omega0 = (stiffness / mass).sqrt();
    let zeta = damping / (2.0 * (stiffness * mass).sqrt());
    let t = time_ms.max(0.0) / 1000.0;
    let x0 = from - to;
    let v0 = initial_velocity;
    let x = if zeta < 1.0 - 1e-6 {
        let omega_d = omega0 * (1.0 - zeta * zeta).sqrt();
        let decay = (-zeta * omega0 * t).exp();
        let c1 = x0;
        let c2 = (v0 + zeta * omega0 * x0) / omega_d;
        decay * (c1 * (omega_d * t).cos() + c2 * (omega_d * t).sin())
    } else if zeta <= 1.0 + 1e-6 {
        let decay = (-omega0 * t).exp();
        decay * (x0 + (v0 + omega0 * x0) * t)
    } else {
        let root = (zeta * zeta - 1.0).sqrt();
        let r1 = -omega0 * (zeta - root);
        let r2 = -omega0 * (zeta + root);
        let a = (v0 - r2 * x0) / (r1 - r2);
        let b = (x0 * r1 - v0) / (r1 - r2);
        a * (r1 * t).exp() + b * (r2 * t).exp()
    };
    to + x
}

/// Computes the settling time in milliseconds for a spring to stay within
/// `epsilon` (relative to the travel distance) of its target.
pub fn spring_settling_time_ms(
    params: SpringParams,
    from: f64,
    to: f64,
    initial_velocity: f64,
    epsilon: f64,
) -> f64 {
    let stiffness = params.stiffness.max(1e-6);
    let mass = params.mass.max(1e-6);
    let damping = params.damping.max(0.0);
    let omega0 = (stiffness / mass).sqrt();
    let zeta = damping / (2.0 * (stiffness * mass).sqrt());
    let delta = (to - from).abs();
    if delta < 1e-9 {
        return 0.0;
    }
    let eps = epsilon.clamp(1e-6, 0.5) * delta;
    let x0 = from - to;
    let v0 = initial_velocity;

    if zeta < 1.0 - 1e-6 {
        let omega_d = omega0 * (1.0 - zeta * zeta).sqrt();
        let c2 = (v0 + zeta * omega0 * x0) / omega_d;
        let amplitude = (x0 * x0 + c2 * c2).sqrt();
        let sigma = zeta * omega0;
        if sigma <= 1e-9 {
            return 60_000.0;
        }
        let t = (amplitude / eps).max(1.0).ln() / sigma;
        return (t.max(0.0) * 1000.0).min(60_000.0);
    }

    // Critical / overdamped: numerically find first time after which the
    // displacement remains within half the tolerance.
    let check_tolerance = eps * 0.5;
    let mut high_seconds = 0.5f64;
    while high_seconds < 60.0
        && (spring_evaluate(params, from, to, high_seconds * 1000.0, initial_velocity) - to).abs()
            > check_tolerance
    {
        high_seconds *= 2.0;
    }
    let steps = 2000usize;
    let step_seconds = high_seconds / steps as f64;
    let mut previous = 0.0f64;
    for step in 0..=steps {
        let current = step as f64 * step_seconds;
        let value = (spring_evaluate(params, from, to, current * 1000.0, initial_velocity) - to).abs();
        let next_value = (spring_evaluate(params, from, to, (current + step_seconds) * 1000.0, initial_velocity) - to).abs();
        if value <= check_tolerance && next_value <= check_tolerance {
            let mut low = previous;
            let mut high = current;
            for _ in 0..40 {
                let mid = 0.5 * (low + high);
                let mid_value = (spring_evaluate(params, from, to, mid * 1000.0, initial_velocity) - to).abs();
                if mid_value <= check_tolerance {
                    high = mid;
                } else {
                    low = mid;
                }
            }
            return (high * 1000.0).max(0.0);
        }
        previous = current;
    }
    (high_seconds * 1000.0).min(60_000.0)
}

/// A sampled spring evaluation point.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SpringStep {
    pub time_ms: f64,
    pub value: f64,
}

impl SpringStep {
    pub fn to_json(&self) -> JsonValue {
        JsonValue::object(vec![
            ("timeMs", JsonValue::Number((self.time_ms * 100.0).round() / 100.0)),
            ("value", JsonValue::Number((self.value * 10_000.0).round() / 10_000.0)),
        ])
    }
}

/// Samples a spring over `duration_ms` into `samples` evenly spaced points.
pub fn spring_curve(
    params: SpringParams,
    from: f64,
    to: f64,
    duration_ms: f64,
    samples: usize,
    initial_velocity: f64,
) -> Vec<SpringStep> {
    let samples = samples.max(2);
    let duration = duration_ms.max(0.0);
    let mut out = Vec::with_capacity(samples);
    for index in 0..samples {
        let time_ms = duration * index as f64 / (samples - 1) as f64;
        out.push(SpringStep {
            time_ms,
            value: spring_evaluate(params, from, to, time_ms, initial_velocity),
        });
    }
    out
}

/// Complete motion generation output.
#[derive(Debug, Clone)]
pub struct MotionGeneration {
    pub name: String,
    pub duration_ms: f64,
    pub fps: u32,
    pub tracks: Vec<Track>,
    pub easing: Easing,
    pub spring: Option<SpringParams>,
    pub spring_samples: Vec<SpringStep>,
    pub css: String,
}

impl MotionGeneration {
    pub fn evaluate_at(&self, time_ms: f64) -> Vec<(String, f64)> {
        self.tracks
            .iter()
            .map(|track| (track.property.clone(), track.evaluate(time_ms)))
            .collect()
    }

    pub fn to_json(&self) -> JsonValue {
        let spring_json = match self.spring {
            Some(params) => params.to_json(),
            None => JsonValue::Null,
        };
        JsonValue::object(vec![
            ("engine", JsonValue::str("motion")),
            ("name", JsonValue::str(self.name.clone())),
            ("durationMs", JsonValue::Number(self.duration_ms)),
            ("fps", JsonValue::int(self.fps as i64)),
            ("easing", JsonValue::str(self.easing.to_css())),
            (
                "tracks",
                JsonValue::array(self.tracks.iter().map(Track::to_json)),
            ),
            ("spring", spring_json),
            (
                "springSamples",
                JsonValue::array(self.spring_samples.iter().map(SpringStep::to_json)),
            ),
            ("css", JsonValue::str(self.css.clone())),
        ])
    }
}

fn css_ident(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|ch| if ch.is_ascii_alphanumeric() || ch == '-' { ch } else { '-' })
        .collect();
    let trimmed = cleaned.trim_matches('-');
    if trimmed.starts_with("ocode-") {
        trimmed.to_owned()
    } else {
        format!("ocode-{}", trimmed)
    }
}

fn render_css(name: &str, duration_ms: f64, tracks: &[Track], easing: Easing) -> String {
    let ident = css_ident(name);
    let mut css = String::new();
    css.push_str("/* O Code Motion Engine - generated keyframes */\n");
    css.push_str(&format!("@keyframes {} {{\n", ident));
    for percent in [0.0f64, 25.0, 50.0, 75.0, 100.0] {
        let time = duration_ms * percent / 100.0;
        let mut declarations: Vec<String> = Vec::new();
        let mut transforms: Vec<String> = Vec::new();
        for track in tracks {
            let value = track.evaluate(time);
            match track.property.as_str() {
                "opacity" => declarations.push(format!("opacity: {:.4}", value.clamp(0.0, 1.0))),
                "translateX" => transforms.push(format!("translateX({:.2}px)", value)),
                "translateY" => transforms.push(format!("translateY({:.2}px)", value)),
                "scale" => transforms.push(format!("scale({:.4})", value)),
                "rotate" => transforms.push(format!("rotate({:.2}deg)", value)),
                _ => {}
            }
        }
        if !transforms.is_empty() {
            declarations.insert(0, format!("transform: {}", transforms.join(" ")));
        }
        css.push_str(&format!("  {:.0}% {{ {} }}\n", percent, declarations.join("; ")));
    }
    css.push_str("}\n");
    css.push_str(&format!(
        ".{} {{\n  animation: {} {:.0}ms {} both;\n}}\n",
        ident,
        ident,
        duration_ms,
        easing.to_css()
    ));
    css
}

/// Generates a prompt-driven motion spec (keyframes, spring physics, CSS).
pub fn generate_motion(prompt: &str) -> MotionGeneration {
    let lower = prompt.to_lowercase();
    let contains = |words: &[&str]| words.iter().any(|word| lower.contains(word));

    let duration_ms = if contains(&["fast", "quick", "snappy", "instant"]) {
        300.0
    } else if contains(&["slow", "gentle", "smooth", "calm"]) {
        1000.0
    } else {
        600.0
    };
    let fps = if lower.contains("30 fps") || lower.contains("30fps") {
        30
    } else if lower.contains("120 fps") || lower.contains("120fps") {
        120
    } else {
        60
    };

    let wants_spring = contains(&["spring", "bounce", "bouncy", "elastic", "physics"]);
    let easing = if contains(&["linear"]) {
        Easing::Linear
    } else if contains(&["ease in out", "ease-in-out"]) {
        Easing::EaseInOut
    } else if contains(&["ease in", "ease-in"]) {
        Easing::EaseIn
    } else if contains(&["ease out", "ease-out"]) {
        Easing::EaseOut
    } else if wants_spring {
        Easing::CubicBezier {
            x1: 0.34,
            y1: 1.56,
            x2: 0.64,
            y2: 1.0,
        }
    } else {
        Easing::CubicBezier {
            x1: 0.22,
            y1: 1.0,
            x2: 0.36,
            y2: 1.0,
        }
    };

    let mut tracks: Vec<Track> = Vec::new();
    let mut labels: Vec<&'static str> = Vec::new();

    if contains(&["fade", "opacity"]) {
        tracks.push(Track::new(
            "opacity",
            vec![
                Keyframe::new(0.0, 0.0, easing),
                Keyframe::new(duration_ms, 1.0, easing),
            ],
        ));
        labels.push("fade");
    }
    if contains(&["slide", "left", "enter"]) && !contains(&["right"]) {
        tracks.push(Track::new(
            "translateX",
            vec![
                Keyframe::new(0.0, -48.0, easing),
                Keyframe::new(duration_ms, 0.0, easing),
            ],
        ));
        labels.push("slide");
    } else if contains(&["slide right", "from right", "right"]) {
        tracks.push(Track::new(
            "translateX",
            vec![
                Keyframe::new(0.0, 48.0, easing),
                Keyframe::new(duration_ms, 0.0, easing),
            ],
        ));
        labels.push("slide");
    }
    if contains(&["rise", "from bottom", "slide up", "up", "drop", "down"]) {
        let start = if contains(&["drop", "down"]) { -24.0 } else { 24.0 };
        tracks.push(Track::new(
            "translateY",
            vec![
                Keyframe::new(0.0, start, easing),
                Keyframe::new(duration_ms, 0.0, easing),
            ],
        ));
        labels.push("rise");
    }
    if contains(&["scale", "pop", "zoom", "grow"]) {
        tracks.push(Track::new(
            "scale",
            vec![
                Keyframe::new(0.0, 0.85, easing),
                Keyframe::new(duration_ms, 1.0, easing),
            ],
        ));
        labels.push("scale");
    }
    if contains(&["rotate", "spin", "turn"]) {
        tracks.push(Track::new(
            "rotate",
            vec![
                Keyframe::new(0.0, 0.0, easing),
                Keyframe::new(duration_ms, 360.0, easing),
            ],
        ));
        labels.push("spin");
    }
    if contains(&["shake", "wiggle", "attention"]) {
        tracks.push(Track::new(
            "translateX",
            vec![
                Keyframe::new(0.0, 0.0, Easing::Linear),
                Keyframe::new(duration_ms * 0.2, -8.0, Easing::EaseOut),
                Keyframe::new(duration_ms * 0.4, 8.0, Easing::EaseInOut),
                Keyframe::new(duration_ms * 0.6, -4.0, Easing::EaseInOut),
                Keyframe::new(duration_ms * 0.8, 4.0, Easing::EaseInOut),
                Keyframe::new(duration_ms, 0.0, Easing::EaseOut),
            ],
        ));
        labels.push("shake");
    }

    if tracks.is_empty() {
        tracks.push(Track::new(
            "opacity",
            vec![
                Keyframe::new(0.0, 0.0, easing),
                Keyframe::new(duration_ms, 1.0, easing),
            ],
        ));
        tracks.push(Track::new(
            "translateX",
            vec![
                Keyframe::new(0.0, -32.0, easing),
                Keyframe::new(duration_ms, 0.0, easing),
            ],
        ));
        labels.push("fade");
        labels.push("slide");
    }

    let spring = if wants_spring {
        let params = if contains(&["gentle", "soft", "slow"]) {
            SpringParams {
                stiffness: 120.0,
                damping: 16.0,
                mass: 1.0,
            }
        } else if contains(&["snappy", "stiff", "fast"]) {
            SpringParams {
                stiffness: 300.0,
                damping: 22.0,
                mass: 1.0,
            }
        } else {
            SpringParams::ui_default()
        };
        let samples = spring_curve(params, 0.0, 1.0, 600.0, 7, 0.0);
        tracks.push(Track::new(
            "spring",
            samples
                .iter()
                .map(|step| Keyframe::new(step.time_ms, step.value, Easing::Linear))
                .collect(),
        ));
        if !labels.contains(&"spring") {
            labels.push("spring");
        }
        Some(params)
    } else {
        None
    };
    let spring_samples = match spring {
        Some(params) => spring_curve(params, 0.0, 1.0, 600.0, 7, 0.0),
        None => Vec::new(),
    };

    let mut unique_labels: Vec<&str> = Vec::new();
    for label in labels {
        if !unique_labels.contains(&label) {
            unique_labels.push(label);
        }
    }
    let name = format!("ocode-{}", unique_labels.join("-"));
    let css = render_css(&name, duration_ms, &tracks, easing);

    MotionGeneration {
        name,
        duration_ms,
        fps,
        tracks,
        easing,
        spring,
        spring_samples,
        css,
    }
}

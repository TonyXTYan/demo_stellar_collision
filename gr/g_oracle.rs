//! Oracle for demo_stellar_collision: g = nu_obs/nu_emit between a static observer at r_o = 45 and a
//! prograde Keplerian emitter at radius r (a = 0), for photon lambda = L_z/E, from GRKit's shift module.
use grkit_render::shift::{g_stationary, keplerian, KerrPoint, Stationary};
fn main() {
    let obs = Stationary::static_at(&KerrPoint::new(0.0, 45.0, std::f64::consts::FRAC_PI_2)).unwrap();
    let mut rows = vec![];
    for &r in &[6.2f64, 6.8, 7.5, 8.6, 10.1] {
        let emit = keplerian(0.0, r).unwrap();
        for k in 0..=20 {
            let lam = -8.0 + 16.0 * k as f64 / 20.0;
            let g = g_stationary(&obs, &emit, lam);
            rows.push(format!("{{\"r\":{r},\"lambda\":{lam},\"g\":{g:.17e}}}"));
        }
    }
    println!("[{}]", rows.join(",\n"));
}

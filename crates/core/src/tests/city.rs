//! What a city is laid out from, and when its traffic lights change.
use super::*;
use crate::city::{City, light};
use crate::manifest::Manifest;
use crate::sim::height_at;

/// The largest and smallest blocks and streets there can be, and the usual ones.
pub const SIZES: [(f32, f32); 5] = [(40.0, 12.0), (40.0, 20.0), (62.0, 14.0), (90.0, 12.0), (90.0, 20.0)];

#[test]
fn a_city_is_the_same_everywhere_and_costs_nothing_to_send() {
    let h = Host::new(&town(30)).unwrap();
    let sent = h.world.manifest.public_json();
    assert!(sent.len() < 12_000, "{} bytes", sent.len());
    assert!(!h.save_json().contains("city-") && !h.save_json().contains("traffic"));
    let c = Client::new(&sent).unwrap();
    let list = |m: &Manifest| {
        m.objects
            .iter()
            .filter(|o| o.made && !o.is_dynamic())
            .map(|o| format!("{}{:?}{:?}", o.kind, o.pos, o.size))
            .collect::<Vec<_>>()
    };
    assert_eq!(list(&h.world.manifest), list(&c.world.manifest));
    assert!(list(&c.world.manifest).len() > 300);
    for s in 0..45u16 {
        assert!(h.world.car_body(s).is_some() && c.world.car_body(s).is_some(), "car {s}")
    }
    // Nothing solid stands in a driving lane.
    let city = h.world.manifest.city;
    for o in h.world.manifest.objects.iter().filter(|o| o.kind == "building" || o.kind == "tree") {
        for i in 0..=5 {
            let r = city.street(i);
            assert!((o.pos[0] - r).abs() > city.road / 2.0 && (o.pos[2] - r).abs() > city.road / 2.0, "{o:?}");
        }
    }
}

#[test]
fn street_lamps_stand_evenly_and_look_the_same_from_either_end() {
    // The page paints their light by itself and relies on this.
    for (block, lamps) in [(40.0, 2), (62.0, 2), (67.0, 2), (68.0, 3), (90.0, 3)] {
        let city = City { blocks: 1, block, ..Default::default() }.sanitize();
        let row = block / 2.0 - 0.75;
        let street = city.build(1).into_iter().filter(|o| o.kind == "lamp" && (o.pos[2] - row).abs() < 0.01);
        let mut along: Vec<f32> = street.map(|o| o.pos[0]).collect();
        along.sort_by(f32::total_cmp);
        assert_eq!(along.len(), lamps, "blocks of {block} m");
        for (a, b) in along.iter().zip(along.iter().rev()) {
            assert!((a + b).abs() < 0.02, "blocks of {block} m: {along:?}");
        }
        for pair in along.windows(2) {
            assert!((pair[1] - pair[0] - block / lamps as f32).abs() < 0.02, "blocks of {block} m: {along:?}");
        }
    }
}

#[test]
fn crossing_streets_never_have_a_go_light_at_the_same_time() {
    for node in [[0, 0], [1, 0], [2, 3], [5, 5], [12, 11]] {
        let mut green = [0; 4];
        for tick in 0..22 * 60 {
            let see = [0, 1, 2, 3].map(|dir| light(node, dir, tick as f32 / 60.0));
            assert!(see[0] == 2 || see[1] == 2, "{node:?} after {tick} steps: {see:?}");
            assert_eq!(see[..2], see[2..], "both ways along one street see the same light");
            for (g, s) in green.iter_mut().zip(see) {
                *g += (s == 0) as u32;
            }
        }
        assert!(green.iter().all(|g| *g > 8 * 60), "{node:?}: everyone gets a turn of eight seconds, not {green:?}");
    }
}

#[test]
fn a_light_always_goes_from_green_to_amber_to_red() {
    let mut seen = vec![];
    for tick in 0..3 * 22 * 60 {
        let now = light([2, 3], 1, tick as f32 / 60.0);
        if seen.last() != Some(&now) {
            seen.push(now)
        }
    }
    assert!(seen.len() >= 9, "three rounds, but only {seen:?}");
    assert!(seen.windows(2).all(|w| w[1] == (w[0] + 1) % 3), "{seen:?}");
}

#[test]
fn streets_and_span_agree_for_every_size_of_city() {
    for (block, road) in SIZES {
        for blocks in 1..=7 {
            let c = City { blocks, block, road, ..Default::default() }.sanitize();
            let plan = c.plan();
            let near = |a: f32, b: f32| (a - b).abs() < 0.01;
            assert_eq!(plan.streets.len(), blocks as usize + 1, "a street on both sides of every block");
            assert!(plan.streets.windows(2).all(|w| near(w[1] - w[0], block + road)), "{plan:?}");
            // The outer edge of the first and last street is the edge of the city.
            assert!(near(plan.streets[0] - road / 2.0, -plan.span / 2.0), "{plan:?}");
            assert!(near(plan.streets[blocks as usize] + road / 2.0, plan.span / 2.0), "{plan:?}");
            // A car two metres wide fits between the middle and a car parked at the kerb.
            assert!(c.lane() > 1.0 && c.lane() + 1.0 < road / 2.0 - 2.15, "lane {} in a {road} m street", c.lane());
        }
    }
}

#[test]
fn the_plan_for_the_page_is_plain_json() {
    let plan = |city: Value| {
        let realm = Manifest::parse(&json!({ "city": city }).to_string()).unwrap();
        serde_json::to_string(&realm.city.plan()).unwrap()
    };
    assert_eq!(
        plan(json!({"blocks": 2, "block": 60, "road": 14})),
        r#"{"kerb":0.15,"cycle":22.0,"go":8.5,"amber":1.5,"span":162.0,"streets":[-74.0,0.0,74.0],"lane":2.38}"#
    );
    let none = r#"{"kerb":0.15,"cycle":22.0,"go":8.5,"amber":1.5,"span":0.0,"streets":[],"lane":2.38}"#;
    assert_eq!(plan(json!({})), none);
}

#[test]
fn the_ground_under_a_city_is_level_and_dry_in_every_landscape() {
    for biome in ["meadow", "island", "desert", "snow", "neon", "city"] {
        let terrain = json!({"biome": biome, "height": 120, "size": 40, "flat": 0, "water": 5, "seed": 3});
        let file = json!({"terrain": terrain, "city": {"blocks": 4}}).to_string();
        let Manifest { terrain: ground, city, .. } = Manifest::parse(&file).unwrap();
        let edge = city.span() / 2.0;
        assert!(ground.size > edge * 2.0 && ground.water < -50.0, "{biome}: {ground:?}");
        for (x, z) in (0..=40).flat_map(|i| (0..=40).map(move |j| (i as f32 / 20.0 - 1.0, j as f32 / 20.0 - 1.0))) {
            let high = height_at(&ground, x * edge, z * edge);
            assert!(high.abs() < 0.01, "{biome}: {high} m at {x}, {z}");
        }
        let past = height_at(&ground, edge * 3.0, 0.0).abs() + height_at(&ground, 0.0, edge * 3.0).abs();
        assert!(past > 1.0, "{biome}: there are no hills outside the city");
    }
}

#[test]
fn a_city_keeps_to_its_limits_and_fits_into_the_largest_realm() {
    let clean = |field: &str, value: Value| {
        let mut city = json!({"blocks": 3});
        city[field] = value;
        serde_json::to_value(Manifest::parse(&json!({ "city": city }).to_string()).unwrap().city).unwrap()[field]
            .as_f64()
            .unwrap()
    };
    for (field, low, high, usual) in
        [("block", 40.0, 90.0, 62.0), ("road", 12.0, 20.0, 14.0), ("height", 8.0, 160.0, 80.0)]
    {
        assert_eq!(clean(field, json!(0.5)), low, "{field}");
        assert_eq!(clean(field, json!(1e6)), high, "{field}");
        for missing in [json!(0), json!(-50), json!(1e39)] {
            assert_eq!(clean(field, missing), usual, "{field}");
        }
    }
    assert_eq!(clean("cars", json!(u32::MAX)), 120.0);
    assert_eq!(clean("people", json!(u32::MAX)), 500.0);
    for (block, road) in SIZES {
        let c = City { blocks: u32::MAX, block, road, ..Default::default() }.sanitize();
        assert!(c.span() <= 940.0 && c.span() + c.pitch() > 940.0, "{} blocks of {block} m", c.blocks);
    }
}

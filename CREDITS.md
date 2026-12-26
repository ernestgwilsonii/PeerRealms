# Credits

PeerRealms itself is published under the [MIT licence](LICENSE). It stands on the work of others.

## Models, pictures and movement

Names `like this` are files in `web/public`.

- **People and their moves** (`people`): [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) avatar
  library, Copyright (c) 2020 Microsoft, [MIT](LICENSES/Microsoft-Rocketbox.txt). Converted and made smaller by
  `tools/people.mjs`.
- **Car** (`car`): "Car Concept" by Eric Chadwick, (c) 2024 Darmstadt Graphics Group GmbH,
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), from the
  [Khronos glTF Sample Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept), based
  on a public domain model by Unity Fan. Changed by `tools/car.mjs`: Khronos logos removed, simplified and recoloured.
- **Trees** (`trees`, `tree_*`): grown with [EZ-Tree](https://github.com/dgreenheck/ez-tree) by Daniel Greenheck,
  [MIT](LICENSES/EZ-Tree.txt), with its pictures of bark and leaves. Cut down for phones by `tools/trees.mjs`.
- **Robot** (`robot`): RobotExpressive by Tomás Laulhé, changed by Don McCurdy, CC0.
- **Street furniture**, CC0 from [Poly Haven](https://polyhaven.com): `barrel_03`, `concrete_road_barrier_02`,
  `covered_car`, `exterior_aircon_unit`, `fire_hydrant`, `large_iron_gate`, `metal_trash_can`,
  `modular_chainlink_fence`, `modular_fire_escape`, `modular_street_seating`, `old_tyre`, `rollershutter_door`,
  `rollershutter_window_01`, `rollershutter_window_03`, `street_lamp_01`, `utility_box_02`, `water_manhole_cover`,
  `wooden_crate_01`.
- **Ground, walls and roads**, CC0 from [Poly Haven](https://polyhaven.com): `grass` is aerial_grass_rock, `rock` is
  rock_face_03, `sand` is coast_sand_01, `snow` is snow_02, `brick` is red_brick_03, `concrete` is concrete_wall_006,
  `pavement` is pavement_02, `asphalt` is asphalt_02, `corrugated` is rusty_corrugated_iron.

Buildings, everyday cars, weather, water, sky and all sounds are made by the code in this repository.

## Software

- [three.js](https://threejs.org) (MIT) draws everything.
- [Rapier](https://rapier.rs) (Apache-2.0) does the physics. It is part of the compiled core; the notices of
  everything in there are in [web/core/LICENSES.txt](web/core/LICENSES.txt).
- [Trystero](https://github.com/dmotz/trystero) (MIT) lets peers find each other.
- [werift](https://github.com/shinyoshiaki/werift-webrtc) (MIT) is WebRTC for Node.js.
- [qrcode](https://github.com/soldair/node-qrcode) (MIT) draws the QR codes.
- [axum](https://github.com/tokio-rs/axum) and [tokio](https://tokio.rs) (MIT) carry the central server.

A built copy of the page has all of these notices in `credits.txt`.

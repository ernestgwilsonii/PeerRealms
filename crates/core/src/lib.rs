//! The rules of PeerRealms: one simulation for phone, PC, peer-to-peer host and
//! central server. It is compiled to WebAssembly for browsers and Node, and to
//! native code for the server.
//!
//! Every realm has one [`Host`](host::Host), which decides everything. Every
//! visitor has a [`Client`](client::Client), which guesses ahead so that moving
//! feels instant, and corrects itself when the host says otherwise. The guesses
//! are right because both run the same step code, so a rule of movement must
//! never exist in two versions.
//!
//! | Module       | What it does                                                          |
//! | ------------ | --------------------------------------------------------------------- |
//! | [`manifest`] | What a realm file can hold, and how one from a stranger is cleaned    |
//! | [`sim`]      | The ground, the solid things on it, and how people move among them    |
//! | [`car`]      | How a car drives, and how people get in and out                       |
//! | [`city`]     | Streets, buildings and traffic lights, laid out from a few numbers    |
//! | [`traffic`]  | The cars that drive about in a city by themselves                     |
//! | [`weapons`]  | Who holds what, and what happens to things that are hit               |
//! | [`host`]     | Who is here, who may do what, and what everyone is told               |
//! | [`client`]   | One player's side: prediction, correction, and what to draw           |
//! | [`net`]      | The packets for movement, byte by byte                                |
//! | `wasm`       | What JavaScript can call. Only there when compiled to WebAssembly     |
//!
//! # How a host and a client talk
//!
//! Nothing in here opens a connection or looks at a clock. Whoever runs a host
//! or a client carries two kinds of messages between them:
//!
//! - **Text that always arrives**: joining, chat, building. [`Host::join`](host::Host::join)
//!   queues a `welcome` with the realm in it, and the client is made from that.
//!   [`Host::drain`](host::Host::drain) hands over what is to be sent.
//! - **Small packets that may get lost**: movement. Sixty times a second
//!   [`Client::step`](client::Client::step) returns the latest inputs for the host. Twenty times a
//!   second [`Host::snapshot`](host::Host::snapshot) returns the answer: where that player really is,
//!   and what is moving around them.
//!
//! ```
//! use peerrealms_core::{client::Client, host::Host};
//!
//! // Somebody opens a realm, and Ann joins.
//! let mut host = Host::new(r#"{"name": "Meadow", "terrain": {"height": 0}}"#)?;
//! let ann = host.join("her-key", "Ann", "#4f8cff", "", false).expect("the realm is not full");
//!
//! // The first message to her is the welcome. Her client starts from the realm in it.
//! let welcome: serde_json::Value = serde_json::from_str(&host.drain()[0].json)?;
//! let mut client = Client::new(&welcome["realm"].to_string())?;
//!
//! // Two seconds of walking straight ahead, on a perfect connection.
//! for tick in 1..=120 {
//!     let inputs = client.step(0.0, -1.0, 0.0, 0);
//!     host.on_input(ann, &inputs);
//!     if host.step() {
//!         client.on_snapshot(&host.snapshot(ann), tick as f64 * 1000.0 / 60.0);
//!     }
//! }
//! assert!(client.body.pos.z < -8.0, "she walked about nine metres");
//! assert_eq!(host.player_count(), 1);
//! # Ok::<(), Box<dyn std::error::Error>>(())
//! ```
pub mod car;
pub mod city;
pub mod client;
pub mod host;
pub mod manifest;
pub mod net;
pub mod sim;
pub mod traffic;
pub mod weapons;

#[cfg(test)]
mod tests;
#[cfg(target_arch = "wasm32")]
mod wasm;

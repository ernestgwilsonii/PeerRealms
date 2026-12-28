//! The command line of the central server: reads the options and listens. All
//! the rest is in `lib.rs`.
mod args;

use args::{Args, help};
use peerrealms_server::{Config, serve};
use std::io::ErrorKind;
use std::process::exit;

#[tokio::main]
async fn main() {
    let args = match Args::parse(std::env::args().skip(1), std::env::var("PEERREALMS_PORT").ok()) {
        Ok(Some(args)) => args,
        Ok(None) => return println!("{}", help()),
        Err(why) => {
            eprintln!("{why}\n\n{}", help());
            exit(2);
        }
    };
    let listener = match tokio::net::TcpListener::bind((args.bind.as_str(), args.port)).await {
        Ok(l) => l,
        // It never takes another port by itself: links and PeerGates lead to this one.
        Err(e) => {
            eprintln!("Cannot listen on {}:{}: {e}", args.bind, args.port);
            match e.kind() {
                ErrorKind::AddrInUse => eprintln!("Another program has this port, or this server runs already."),
                ErrorKind::PermissionDenied => eprintln!("The system keeps this port for itself."),
                _ => exit(1),
            }
            eprintln!("Choose another one with --port, or with the environment variable PEERREALMS_PORT.");
            exit(1);
        }
    };
    if let Ok(address) = listener.local_addr() {
        println!("peerrealms server on http://{address}");
    }
    let admin = std::env::var("PEERREALMS_ADMIN").ok();
    let config = Config { realms: args.realms, web: args.web, admin, proxy: args.proxy };
    serve(listener, config, asked_to_stop()).await.expect("server failed");
}

/// Waits for Ctrl+C, or for the signal that service managers use on Linux and macOS.
async fn asked_to_stop() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let mut terminate = signal(SignalKind::terminate()).expect("cannot listen for signals");
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = terminate.recv() => {}
        }
    }
    #[cfg(not(unix))]
    let _ = tokio::signal::ctrl_c().await;
}

//! One player's WebSocket: who they are, and then messages both ways until one
//! side is gone.
use crate::room::{Cmd, Door, Visitor};
use axum::extract::ws::{Message, WebSocket};
use serde_json::Value;
use std::time::Duration;
use tokio::sync::{mpsc, oneshot};
use tokio::time::{Instant, timeout, timeout_at};

/// Carries one player from their hello to their goodbye. Whoever sends nothing
/// for as long as `patience` is taken to be gone.
pub async fn play(mut ws: WebSocket, room: Door, admin_key: Option<String>, patience: Duration) {
    let hello = timeout(Duration::from_secs(10), ws.recv()).await;
    let Ok(Some(Ok(Message::Text(hello)))) = hello else { return };
    let visitor = read_hello(&hello, admin_key.as_deref());

    let (out, mut inbox) = mpsc::channel(256);
    let (reply, seat) = oneshot::channel();
    let _ = room.send(Cmd::Join { visitor, out, reply });
    // No answer means that the room has just crashed. The next visitor starts it again.
    let Ok(seat) = seat.await else { return };
    let Some(seat) = seat else {
        let _ = ws.send(Message::text(r#"{"t":"bye","text":"This realm is full"}"#)).await;
        return;
    };

    let mut gone = Instant::now() + patience;
    loop {
        tokio::select! {
            m = inbox.recv() => {
                // The room lets go of a player when it reloads, or when they cannot keep up.
                let Some(m) = m else { break };
                // With the connection dead, sending waits for ever.
                if !matches!(timeout_at(gone, ws.send(m)).await, Ok(Ok(()))) { break }
            }
            m = timeout_at(gone, ws.recv()) => {
                gone = Instant::now() + patience;
                let sent = match m {
                    Ok(Some(Ok(Message::Binary(b)))) => room.send(Cmd::Input(seat, b.into())),
                    Ok(Some(Ok(Message::Text(t)))) => room.send(Cmd::Text(seat, t.to_string())),
                    Ok(Some(Ok(Message::Ping(_) | Message::Pong(_)))) => Ok(()),
                    _ => break,
                };
                if sent.is_err() { break }
            }
        }
    }
    let _ = room.send(Cmd::Leave(seat));
}

/// The first message, `Hello` in web/src/net/link.ts. Whatever is missing or odd
/// stays empty: the core gives everyone a name, a colour and a look.
fn read_hello(json: &str, admin_key: Option<&str>) -> Visitor {
    let hello: Value = serde_json::from_str(json).unwrap_or_default();
    let field = |k: &str| hello[k].as_str().unwrap_or_default().chars().take(100).collect::<String>();
    Visitor {
        key: field("key"),
        name: field("name"),
        color: field("color"),
        look: field("look"),
        // Whoever knows the server's admin key is an admin.
        admin: admin_key.is_some() && hello["admin"].as_str() == admin_key,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::room::{Out, Seat};
    use axum::extract::WebSocketUpgrade;
    use axum::{Router, routing::get};
    use futures_util::{SinkExt, StreamExt};
    use tokio::net::{TcpListener, TcpStream};
    use tokio::time::sleep;
    use tokio_tungstenite::tungstenite::Message as Sent;
    use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

    type Browser = WebSocketStream<MaybeTlsStream<TcpStream>>;

    /// Somebody who has connected and not said a word yet. The test plays the part
    /// of the room and gets their commands.
    async fn connect(patience: Duration) -> (Browser, mpsc::UnboundedReceiver<Cmd>) {
        let (door, room) = mpsc::unbounded_channel();
        let answer = async move |ws: WebSocketUpgrade| ws.on_upgrade(move |ws| play(ws, door, None, patience));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let at = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, Router::new().route("/", get(answer))).await });
        (connect_async(format!("ws://{at}/")).await.unwrap().0, room)
    }

    /// The same, and they have just said hello.
    async fn knock(patience: Duration) -> (Browser, mpsc::UnboundedReceiver<Cmd>) {
        let (mut browser, room) = connect(patience).await;
        browser.send(Sent::text("{}")).await.unwrap();
        (browser, room)
    }

    /// Lets them in. What goes into the last of the three is sent to them.
    async fn come_in(patience: Duration) -> (Browser, mpsc::UnboundedReceiver<Cmd>, Out) {
        let (browser, mut room) = knock(patience).await;
        let Some(Cmd::Join { out, reply, .. }) = next(&mut room).await else { panic!("nobody came in") };
        reply.send(Some(Seat::default())).unwrap();
        (browser, room, out)
    }

    async fn next(room: &mut mpsc::UnboundedReceiver<Cmd>) -> Option<Cmd> {
        timeout(Duration::from_secs(20), room.recv()).await.expect("nothing from the player")
    }

    async fn is_cut_off(browser: &mut Browser) {
        let last = timeout(Duration::from_secs(20), browser.next()).await.expect("still connected");
        assert!(!matches!(last, Some(Ok(_))), "{last:?}");
    }

    /// Time goes by, and nobody has to wait: a clock that is stopped jumps ahead
    /// whenever all are asleep. It must not be stopped while something is on its way.
    async fn pass(seconds: u64) {
        tokio::time::pause();
        sleep(Duration::from_secs(seconds)).await;
        tokio::time::resume();
    }

    #[tokio::test]
    async fn a_room_that_crashes_is_not_said_to_be_full() {
        let (mut browser, room) = knock(Duration::from_secs(20)).await;
        drop(room);
        is_cut_off(&mut browser).await;
    }

    #[tokio::test]
    async fn whoever_connects_and_never_says_hello_is_cut_off_after_10_seconds() {
        let (mut browser, _room) = connect(crate::PATIENCE).await;
        pass(11).await;
        is_cut_off(&mut browser).await;
    }

    #[tokio::test]
    async fn a_hello_may_take_a_while() {
        let (mut browser, mut room) = connect(crate::PATIENCE).await;
        // The rest of the 10 seconds is for a test on a busy computer.
        pass(5).await;
        browser.send(Sent::text("{}")).await.unwrap();
        assert!(matches!(next(&mut room).await, Some(Cmd::Join { .. })));
    }

    #[tokio::test]
    async fn a_player_who_says_nothing_any_more_is_let_go() {
        let (mut browser, mut room, out) = come_in(Duration::from_millis(300)).await;
        // The realm goes on, and whatever it sends still arrives.
        tokio::spawn(async move {
            while out.send(Message::text("news")).await.is_ok() {
                sleep(Duration::from_millis(20)).await;
            }
        });
        tokio::spawn(async move { while let Some(Ok(_)) = browser.next().await {} });
        assert!(matches!(next(&mut room).await, Some(Cmd::Leave(_))));
    }

    #[tokio::test]
    async fn a_player_whose_browser_takes_nothing_in_is_let_go() {
        let (_browser, mut room, out) = come_in(Duration::from_millis(300)).await;
        // More than any network buffer holds, so that sending gets stuck.
        tokio::spawn(async move { while out.send(Message::binary(vec![0; 1 << 20])).await.is_ok() {} });
        assert!(matches!(next(&mut room).await, Some(Cmd::Leave(_))));
    }

    #[tokio::test]
    async fn a_player_whose_tab_is_in_the_background_stays() {
        let (mut browser, mut room, _out) = come_in(crate::PATIENCE).await;
        for silence in 1..=3 {
            // Such a tab speaks once a minute, and the network may be slow.
            pass(100).await;
            browser.send(Sent::text("still here")).await.unwrap();
            assert!(matches!(next(&mut room).await, Some(Cmd::Text(..))), "let go in silence {silence}");
        }
    }

    #[test]
    fn a_hello_cannot_fill_the_memory() {
        let hello = serde_json::json!({"key": "k".repeat(16_000), "name": "Ann"}).to_string();
        let visitor = read_hello(&hello, None);
        assert_eq!((visitor.key.len(), visitor.name.as_str()), (100, "Ann"));
    }
}

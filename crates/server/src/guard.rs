//! Keeps other websites out of a server that is there for this computer only.
//! A website can point its own name at this computer, or open a WebSocket to
//! it, and the browser of whoever looks at that website lets it through. But
//! the browser also says which name it used (`Host`) and which page is asking
//! (`Origin`).
use axum::extract::Request;
use axum::http::{HeaderName, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};

const REFUSAL: &str = "This server is for this computer only. \
    If a web server or a tunnel lets others in, start it with --proxy.\n";

pub async fn only_this_computer(request: Request, next: Next) -> Response {
    let headers = request.headers();
    let says = |name: HeaderName| headers.get(name).map(|value| value.to_str().unwrap_or_default());
    let name = says(header::HOST).is_some_and(is_here);
    // Without an origin it is no other page: somebody opened this one, or it asks for its own files.
    let page = says(header::ORIGIN).is_none_or(|page| page.split_once("://").is_some_and(|(_, host)| is_here(host)));
    if name && page { next.run(request).await } else { (StatusCode::FORBIDDEN, REFUSAL).into_response() }
}

/// Whether this is a name for the computer that asks, with a port or without.
fn is_here(host: &str) -> bool {
    let name = host.trim_end_matches(|c: char| c.is_ascii_digit()).strip_suffix(':').unwrap_or(host);
    ["localhost", "127.0.0.1", "[::1]"].contains(&name)
}

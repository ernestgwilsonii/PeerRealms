//! The program itself: its options, and the admin key from the environment.
use crate::{get, get_as, knock, plaza, soon};
use serde_json::json;
use std::io::{BufRead, BufReader};
use std::net::SocketAddr;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// Stopped when the test ends, whatever happens.
struct Program(Child);

impl Drop for Program {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

/// Port 0 lets the system choose a free one: a real server may be running on this computer.
fn program(options: &[&str]) -> Command {
    let mut command = without_port(options);
    command.args(["--port", "0"]);
    command
}

/// Nothing says where it should listen, neither an option nor the computer it runs on.
fn without_port(options: &[&str]) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_peerrealms-server"));
    command.args(options).env_remove("PEERREALMS_ADMIN").env_remove("PEERREALMS_PORT");
    command.stdout(Stdio::piped()).stderr(Stdio::piped());
    command
}

/// Runs the program until it stops by itself. Returns whether it was happy,
/// what it printed, and what it complained about.
fn run(options: &[&str]) -> (bool, String, String) {
    end_of(&mut program(options))
}

fn end_of(command: &mut Command) -> (bool, String, String) {
    let mut program = Program(command.spawn().unwrap());
    let start = Instant::now();
    while program.0.try_wait().unwrap().is_none() {
        assert!(start.elapsed() < Duration::from_secs(20), "it did not stop: {command:?}");
        std::thread::sleep(Duration::from_millis(20));
    }
    let output = |from: &mut dyn std::io::Read| std::io::read_to_string(from).unwrap();
    let (said, complained) = (output(program.0.stdout.as_mut().unwrap()), output(program.0.stderr.as_mut().unwrap()));
    (program.0.wait().unwrap().success(), said, complained)
}

/// Starts the program and reads from its first line where it listens.
async fn listen(command: &mut Command) -> (Program, SocketAddr) {
    let mut program = Program(command.spawn().unwrap());
    let mut output = BufReader::new(program.0.stdout.take().unwrap());
    let read = tokio::task::spawn_blocking(move || {
        let mut line = String::new();
        output.read_line(&mut line).unwrap();
        (line, output.into_inner())
    });
    let (line, output) = soon("the address", read).await.unwrap();
    // Kept open: without it, the program could not print anything more.
    program.0.stdout = Some(output);
    let at = line.trim().strip_prefix("peerrealms server on http://").and_then(|at| at.parse().ok());
    (program, at.unwrap_or_else(|| panic!("no address in {line:?}")))
}

/// Gives what the program complains about, line by line. A test must not wait for ever
/// for a line that does not come.
fn complaints(program: &mut Program) -> impl Fn() -> String {
    let lines = BufReader::new(program.0.stderr.take().unwrap()).lines();
    let (tell, heard) = mpsc::channel();
    std::thread::spawn(move || lines.map_while(Result::ok).try_for_each(|line| tell.send(line)));
    move || heard.recv_timeout(Duration::from_secs(20)).expect("no further complaint")
}

#[test]
fn help_shows_the_options() {
    let (happy, said, _) = run(&["--help"]);
    assert!(happy && said.contains("--realms <folder>"), "{said}");
}

#[test]
fn a_mistyped_option_stops_the_program_and_shows_the_options() {
    let (happy, said, complained) = run(&["--relams", "elsewhere"]);
    assert!(!happy && said.is_empty(), "{said}");
    assert!(complained.contains("--relams") && complained.contains("--realms <folder>"), "{complained}");
}

#[test]
fn an_address_that_cannot_be_used_is_reported() {
    // Set aside for documentation, so no computer has it.
    let (happy, _, complained) = run(&["--bind", "192.0.2.1"]);
    assert!(!happy && complained.contains("Cannot listen on 192.0.2.1"), "{complained}");
}

/// Somebody else has it, so nobody can be sure of a port for longer than a moment.
#[tokio::test]
async fn the_environment_says_where_to_listen_and_a_taken_port_is_reported_with_advice() {
    let other = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = other.local_addr().unwrap().port().to_string();
    let (happy, said, complained) = end_of(without_port(&[]).env("PEERREALMS_PORT", &port));
    assert!(!happy && said.is_empty(), "{said}");
    for part in
        [&format!("Cannot listen on 127.0.0.1:{port}"), "Another program has this port", "--port", "PEERREALMS_PORT"]
    {
        assert!(complained.contains(part), "{part:?} is not in {complained}");
    }
    // What is typed counts more.
    let (_program, at) = listen(program(&[]).env("PEERREALMS_PORT", &port)).await;
    assert_ne!(at.port().to_string(), port);
}

#[tokio::test]
async fn two_servers_run_side_by_side_each_with_realms_of_its_own() {
    let dirs = [(); 2].map(|()| tempfile::tempdir().unwrap());
    for (dir, realm) in dirs.iter().zip(["harbour", "tower"]) {
        std::fs::write(dir.path().join(format!("{realm}.json")), plaza().to_string()).unwrap();
    }
    let (_one, here) = listen(&mut program(&["--realms", dirs[0].path().to_str().unwrap()])).await;
    let (_two, there) = listen(&mut program(&["--realms", dirs[1].path().to_str().unwrap()])).await;
    for (at, realm, other) in [(here, "harbour", "tower"), (there, "tower", "harbour")] {
        let list = get(at, "/api/realms", "").await.text();
        assert!(list.contains(realm) && !list.contains(other), "{list}");
        knock(at, realm, json!({"name": "Ann"})).await.unwrap().hear("welcome").await;
    }
}

#[tokio::test]
async fn it_serves_the_folders_it_is_given_to_this_computer_only() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("plaza.json"), plaza().to_string()).unwrap();
    std::fs::write(dir.path().join("index.html"), "the page").unwrap();
    let folder = dir.path().to_str().unwrap();
    let (_program, at) = listen(&mut program(&["--realms", folder, "--web", folder])).await;
    assert!(at.ip().is_loopback(), "{at} can be reached from outside");
    assert!(get(at, "/api/realms", "").await.text().contains("realm:plaza"));
    assert_eq!(get(at, "/", "").await.text(), "the page");
}

#[tokio::test]
async fn it_says_which_files_it_leaves_out_and_does_not_repeat_itself() {
    let dir = tempfile::tempdir().unwrap();
    let write = |file: &str, text: &str| std::fs::write(dir.path().join(file), text).unwrap();
    write("Beach_House.json", "{}");
    write("slip.json", "{ name }");
    write("index.html", "the page");
    let folder = dir.path().to_str().unwrap();
    let (mut program, at) = listen(&mut program(&["--realms", folder, "--web", folder])).await;
    let next = complaints(&mut program);
    assert!(next().starts_with("Left out Beach_House.json: its name"), "before anybody asks");
    assert!(next().starts_with("Left out slip.json: "));
    for _ in 0..3 {
        assert_eq!(get(at, "/api/realms", "").await.text(), "[]");
    }
    // Mended, and then the same slip again.
    write("slip.json", "{}");
    assert!(get(at, "/api/realms", "").await.text().contains("realm:slip"));
    write("slip.json", "{ name }");
    write("Beach_House_2.json", "{}");
    get(at, "/api/realms", "").await;
    assert!(next().starts_with("Left out Beach_House_2.json: "), "repeats itself");
    assert!(next().starts_with("Left out slip.json: "));
}

#[tokio::test]
async fn it_says_which_settings_it_cannot_use() {
    let dir = tempfile::tempdir().unwrap();
    let (realms, web) = (dir.path().join("relams"), dir.path().join("wbe"));
    let options = ["--realms", realms.to_str().unwrap(), "--web", web.to_str().unwrap()];
    let (mut program, _) = listen(program(&options).env("PEERREALMS_ADMIN", "short77")).await;
    let next = complaints(&mut program);
    for about in ["at least 8 characters", options[1], options[3]] {
        let line = next();
        assert!(line.contains(about) && !line.contains("short77"), "{about}: {line}");
    }
}

#[tokio::test]
async fn a_name_of_its_own_has_to_be_asked_for() {
    for (options, status) in [(vec![], 403), (vec!["--proxy"], 200)] {
        let (_program, at) = listen(&mut program(&options)).await;
        assert_eq!(get_as(at, "realms.example.org", "/api/realms", "").await.status, status, "{options:?}");
    }
}

#[tokio::test]
async fn the_admin_key_comes_from_the_environment() {
    let dir = tempfile::tempdir().unwrap();
    let mut locked = plaza();
    locked["rules"]["build"] = json!("host");
    std::fs::write(dir.path().join("plaza.json"), locked.to_string()).unwrap();
    let options = ["--realms", dir.path().to_str().unwrap()];
    let (_program, at) = listen(program(&options).env("PEERREALMS_ADMIN", "correct horse")).await;
    for (key, may_build) in [("correct horse", true), ("wrong horse", false)] {
        let mut browser = knock(at, "plaza", json!({"name": "Ann", "admin": key})).await.unwrap();
        assert_eq!(browser.hear("welcome").await["canBuild"], may_build, "{key}");
    }
}

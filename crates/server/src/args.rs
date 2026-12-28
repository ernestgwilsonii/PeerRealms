//! The command line: options with a value, and a default for each.
use serde_json::Value;
use std::path::PathBuf;

/// Where to listen if nobody says anything else. The commands written in
/// JavaScript, the page and the documents take it from the same list.
fn usual_port() -> u16 {
    let ports: Value = serde_json::from_str(include_str!("../../../ports.json")).expect("ports.json is broken");
    ports["server"].as_u64().and_then(|port| port.try_into().ok()).expect("ports.json has no port for the server")
}

pub fn help() -> String {
    HELP.replace("{port}", &usual_port().to_string())
}

const HELP: &str = "\
peerrealms-server [options]

  --port <number>     where to listen ({port})
  --bind <address>    who can connect: 127.0.0.1 only this computer (the default),
                      0.0.0.0 everyone who can reach it
  --proxy             a web server or tunnel on this computer lets others in, so
                      answer under any name and not only as localhost
  --realms <folder>   the realm files (realms)
  --web <folder>      the built web client (web/dist)
  --help              show this

Two more things come from the environment. PEERREALMS_PORT is where to listen if there
is no --port. PEERREALMS_ADMIN holds the admin key, at least 8 characters. Players who
have it may remove what others built.";

#[derive(Debug, PartialEq)]
pub struct Args {
    pub port: u16,
    pub bind: String,
    pub proxy: bool,
    pub realms: PathBuf,
    pub web: PathBuf,
}

impl Default for Args {
    fn default() -> Self {
        // Open to this computer only: letting others in has to be asked for.
        let (realms, web) = ("realms".into(), "web/dist".into());
        Self { port: usual_port(), bind: "127.0.0.1".into(), proxy: false, realms, web }
    }
}

impl Args {
    /// `wish` is what PEERREALMS_PORT says, which counts less than an option.
    /// None means that they asked for help.
    pub fn parse(mut words: impl Iterator<Item = String>, wish: Option<String>) -> Result<Option<Self>, String> {
        let mut args = Self::default();
        let mut typed = None;
        while let Some(option) = words.next() {
            let mut value =
                || words.next().filter(|v| !v.starts_with("--")).ok_or_else(|| format!("{option} needs a value"));
            match option.as_str() {
                "--port" => {
                    let port = value()?;
                    typed = Some(port.parse().map_err(|_| format!("{port} is not a port number"))?);
                }
                "--bind" => args.bind = value()?,
                "--proxy" => args.proxy = true,
                "--realms" => args.realms = value()?.into(),
                "--web" => args.web = value()?.into(),
                "--help" => return Ok(None),
                _ => return Err(format!("There is no option {option}")),
            }
        }
        if let Some(port) = typed {
            args.port = port;
        } else if let Some(wish) = wish.as_deref().map(str::trim).filter(|wish| !wish.is_empty()) {
            args.port = wish.parse().map_err(|_| format!("PEERREALMS_PORT is {wish}, which is not a port number"))?;
        }
        Ok(Some(args))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(line: &str) -> Result<Option<Args>, String> {
        with_wish(line, None)
    }

    fn with_wish(line: &str, wish: Option<&str>) -> Result<Option<Args>, String> {
        Args::parse(line.split_whitespace().map(String::from), wish.map(String::from))
    }

    #[test]
    fn without_options_only_this_computer_can_connect() {
        let args = parse("").unwrap().unwrap();
        assert_eq!((args.bind.as_str(), args.port, args.proxy), ("127.0.0.1", 15150, false));
        assert_eq!((args.realms, args.web), ("realms".into(), "web/dist".into()));
        assert!(help().contains("where to listen (15150)"));
    }

    #[test]
    fn the_environment_chooses_the_port_unless_an_option_does() {
        let port = |line, wish| with_wish(line, Some(wish)).unwrap().unwrap().port;
        assert_eq!(port("", "8000"), 8000);
        // Command Prompt leaves a space behind it. An empty one is no wish.
        assert_eq!(port("", "8000 "), 8000);
        assert_eq!((port("", ""), port("", " ")), (15150, 15150));
        for wish in ["8000", "eighty"] {
            assert_eq!(port("--port 80", wish), 80, "with {wish}");
        }
        for wish in ["eighty", "65536", "-1"] {
            let why = with_wish("", Some(wish)).expect_err(wish);
            assert!(why.contains("PEERREALMS_PORT") && why.contains(wish), "{wish:?} was answered with {why:?}");
        }
    }

    #[test]
    fn every_option_is_taken_in_any_order() {
        let args = parse("--web site --bind 0.0.0.0 --proxy --realms my/realms --port 80").unwrap().unwrap();
        let (realms, web) = ("my/realms".into(), "site".into());
        assert_eq!(args, Args { port: 80, bind: "0.0.0.0".into(), proxy: true, realms, web });
    }

    #[test]
    fn help_is_not_an_error_and_names_every_option() {
        assert_eq!(parse("--port 80 --help"), Ok(None));
        let names =
            ["--port", "--bind", "--proxy", "--realms", "--web", "--help", "PEERREALMS_PORT", "PEERREALMS_ADMIN"];
        for name in names {
            assert!(help().contains(name), "{name} is not in the help");
        }
    }

    #[test]
    fn a_mistake_is_named_instead_of_ignored() {
        for (line, culprit) in [
            ("--prot 80", "--prot"),
            ("--port=80", "--port=80"),
            ("meadow", "meadow"),
            ("--port", "--port"),
            ("--bind --port 80", "--bind"),
            ("--port eighty", "eighty"),
            ("--port 65536", "65536"),
            ("--port -1", "-1"),
        ] {
            let why = parse(line).expect_err(line);
            assert!(why.contains(culprit), "{line:?} was answered with {why:?}");
        }
    }
}

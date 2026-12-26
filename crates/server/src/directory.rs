//! The folder of realm files: which realms there are, and what the start page
//! says about each.
use peerrealms_core::manifest::Manifest;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

/// What a realm may be called in an address, so also as a file. The page and the
/// commands have the same rule in `web/src/shared/realm-name.ts`.
pub fn valid(name: &str) -> bool {
    let plain = |b: u8| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-';
    !name.is_empty() && name.len() <= 40 && name.bytes().all(plain) && name != "index"
}

/// Where a realm is kept, if the folder has one by this name.
pub fn find(dir: &Path, name: &str) -> Option<PathBuf> {
    (valid(name) && names(dir).any(|n| n == name)).then(|| file(dir, name))
}

/// Every realm people can enter, sorted by id, and a line about each file that
/// is left out. `npm run realms -- list` says the same.
pub fn list(dir: &Path) -> (Vec<Value>, Vec<String>) {
    let mut ids: Vec<String> = names(dir).collect();
    ids.sort();
    let (mut realms, mut left_out) = (vec![], vec![]);
    for id in ids {
        match read(dir, &id) {
            Ok(m) => realms.push(json!({
                "id": id, "address": format!("realm:{id}"), "name": m.name,
                "description": m.description, "biome": m.terrain.biome,
            })),
            Err(why) => left_out.push(format!("Left out {id}.json: {why}")),
        }
    }
    (realms, left_out)
}

fn read(dir: &Path, name: &str) -> Result<Manifest, String> {
    if !valid(name) {
        return Err("its name may hold 1 to 40 small letters, digits and hyphens".into());
    }
    Manifest::parse(&std::fs::read_to_string(file(dir, name)).map_err(|e| e.to_string())?)
}

fn file(dir: &Path, name: &str) -> PathBuf {
    dir.join(format!("{name}.json"))
}

fn names(dir: &Path) -> impl Iterator<Item = String> {
    let files = std::fs::read_dir(dir).into_iter().flatten().flatten();
    files.filter_map(|f| f.file_name().to_str()?.strip_suffix(".json").map(String::from))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_realm_name_is_small_letters_digits_and_hyphens() {
        for name in ["meadow", "my-realm-2", "7", "-", &"x".repeat(40)] {
            assert!(valid(name), "{name:?} should be allowed");
        }
    }

    #[test]
    fn a_name_that_could_reach_another_file_is_refused() {
        for name in [
            "",
            "index",
            "Meadow",
            "my_realm",
            ".",
            "..",
            "../secret",
            "..\\secret",
            "a/b",
            "/etc/passwd",
            "C:",
            "a.json",
            "a b",
            "a\0",
            "a\n",
            "%2e",
            "caf\u{e9}",
            "nul:",
            "a~1",
            &"x".repeat(41),
        ] {
            assert!(!valid(name), "{name:?} should be refused");
        }
    }

    #[test]
    fn a_realm_is_found_by_its_exact_name_only() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("plaza.json"), "{}").unwrap();
        assert_eq!(find(dir.path(), "plaza"), Some(dir.path().join("plaza.json")));
        for name in ["PLAZA", "Plaza", "plaza2", "../plaza", "plaza.json", ""] {
            assert_eq!(find(dir.path(), name), None, "{name:?}");
        }
        assert_eq!(find(&dir.path().join("missing"), "plaza"), None);
    }

    #[test]
    fn a_file_that_nobody_can_enter_is_not_found_but_the_list_says_why() {
        let dir = tempfile::tempdir().unwrap();
        for (file, text) in [
            ("plaza.json", "{}"),
            ("Beach_House.json", "{}"),
            ("index.json", "{}"),
            ("slip.json", "{\n  \"name\": Slip }"),
            ("list.json", "[1]"),
            ("notes.txt", "{}"),
        ] {
            std::fs::write(dir.path().join(file), text).unwrap();
        }
        assert_eq!(find(dir.path(), "Beach_House"), None);
        let (realms, left_out) = list(dir.path());
        assert_eq!(realms.len(), 1);
        let rule = "its name may hold 1 to 40 small letters, digits and hyphens";
        assert_eq!(
            left_out[..2],
            [format!("Left out Beach_House.json: {rule}"), format!("Left out index.json: {rule}")]
        );
        assert!(left_out[2].starts_with("Left out list.json: "), "{left_out:?}");
        assert!(left_out[3].starts_with("Left out slip.json: ") && left_out[3].contains("line 2"), "{left_out:?}");
        assert_eq!(left_out.len(), 4);
    }
}

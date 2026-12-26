# CI is red

## Read what failed

```bash
gh run list --limit 5
gh run view <run id>
gh run view <run id> --log-failed > target/ci.log
```

The second names the red jobs and steps, and quotes failed TypeScript tests at the end. For Rust it only says that
something ended with an error, so take the third: the whole log of each red job, hundreds of lines. Search it for
the words FAIL, error and panicked. Without `gh`, or when it is not logged in, the same is on the Actions page of the
repository.

What the jobs run is in [ci.yml](../../../.github/workflows/ci.yml). Its lines with `npm run` and `cargo` work here as
well. The browser tests are not among them.

## But it works here

Find the row that fits, and check it here instead of pushing again to see.

| CI has                         | So it finds                    | Check it here                                              |
| ------------------------------ | ------------------------------ | ---------------------------------------------------------- |
| Only what was committed        | A file that you forgot to add  | A fresh copy, see below                                    |
| `CI=1`                         | A forgotten `.only`, a core compiled with `--fast`, changed example Realms | The command in [part 4](SKILL.md#4-before-a-commit)        |
| Linux, where capitals count    | `models/Robot.glb` for `robot.glb` in a Realm file, or a link in a document. Imports are safe: `npm run check` compares them | `git ls-files <path>` prints nothing if it is wrong        |
| The oldest Node.js allowed     | A function that is newer. The type check knows the newest Node.js and accepts it | "Added in" in the documentation of Node.js, against `engines` in package.json |
| A look at `wasm.rs`            | Mistakes in `crates/core/src/wasm.rs`, which `cargo test` leaves out | `npm run test:rust`                                        |
| The newest and the oldest Rust | New advice from clippy, or a function newer than `rust-version` in Cargo.toml | Ask the person before `rustup update` or another toolchain |
| Slow, busy computers           | A test that fails now and then | That test alone, with `--repeats=20`                       |

A fresh copy holds the last commit and nothing else. In a new folder outside the project:

```bash
git clone <folder of the project> fresh
cd fresh
npm ci
npm run check
```

Then fix the cause. Starting the run again until it is green only hides a test that fails now and then. Like every push
it needs the person's yes.

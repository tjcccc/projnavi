mod index;
mod metadata;
mod search;
mod setup;

use metadata::Data;
use serde_json::{Value as Json, json};
use std::{
    cmp::Ordering,
    collections::{HashMap, HashSet},
    env, fs, io,
    path::Path,
    sync::LazyLock,
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const VERSION: &str = env!("CARGO_PKG_VERSION");
const MANIFEST: &str = ".projnavi/manifest.json";
fn text(v: &Json) -> &str {
    v.as_str().unwrap_or_default()
}

fn array(v: &Json) -> &[Json] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}

fn strings(v: &Json) -> Vec<&str> {
    array(v).iter().map(text).collect()
}

fn compare(a: &str, b: &str) -> Ordering {
    static COLLATOR: LazyLock<icu_collator::CollatorBorrowed<'static>> = LazyLock::new(|| {
        icu_collator::Collator::try_new(Default::default(), Default::default()).expect("built-in collation data")
    });
    COLLATOR.compare(a, b)
}

fn list(title: &str, items: impl IntoIterator<Item = String>) -> String {
    let mut lines = items.into_iter().collect::<Vec<_>>();
    if lines.is_empty() {
        lines.push("none".into());
    }
    format!("{title}:\n- {}", lines.join("\n- "))
}

fn optional(path: impl AsRef<Path>) -> io::Result<Option<String>> {
    match fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

fn flag<'a>(args: &'a [String], key: &str) -> Option<&'a str> {
    args.iter()
        .position(|s| s == key)
        .and_then(|i| args.get(i + 1))
        .map(String::as_str)
}

fn dispatch(cmd: &str, args: &[String]) -> Result<String> {
    let has = |k: &str| args.iter().any(|a| a == k);
    match cmd {
        "" | "help" | "--help" | "-h" => return Ok(include_str!("../assets/help").trim_end().into()),
        "version" | "--version" | "-v" => return Ok(VERSION.into()),
        "init" | "integrate" => return setup::run(cmd, args),
        "onboard" => return index::onboard(),
        "guide" | "notes" | "verify" => {}
        _ => {
            eprint!("Unknown command: {cmd}\n\n{}", include_str!("../assets/help"));
            std::process::exit(2)
        }
    }
    let limit = if cmd == "guide" && has("--max-items") {
        let val = flag(args, "--max-items").unwrap_or("").parse::<f64>().unwrap_or(0.);
        if !(1.0..=50.0).contains(&val) || val.fract() != 0. {
            return Err("--max-items must be an integer between 1 and 50.".into());
        }
        val as usize
    } else {
        8
    };
    let words = args
        .iter()
        .enumerate()
        .filter(|(i, a)| {
            !a.starts_with("--") && (*i == 0 || !matches!(args[i - 1].as_str(), "--format" | "--max-items"))
        })
        .map(|(_, a)| a.as_str())
        .collect::<Vec<_>>();
    if cmd != "verify" && words.is_empty() {
        return Err("Missing required argument.".into());
    }
    let task = words.join(" ");
    let mut data = Data::load()?;
    if has("--strict") && !data.warnings.is_empty() {
        return Err(data.warnings.join("\n").into());
    }
    if cmd != "verify" {
        data.load_notes()?;
    }
    if cmd == "notes" {
        return Ok(search::notes(&data, &task));
    }
    let manifest: Json = serde_json::from_str(&optional(MANIFEST)?.unwrap_or_else(|| "null".into()))?;
    let report = index::verify(&data, &manifest)?;
    if cmd == "verify" {
        return report.render(&data, has("--non-strict"));
    }
    search::guide(
        &data,
        &task,
        limit,
        &manifest,
        &report,
        flag(args, "--format") == Some("json"),
    )
}

fn main() {
    let mut args = env::args().skip(1);
    let cmd = args.next().unwrap_or_default();
    match dispatch(&cmd, &args.collect::<Vec<_>>()) {
        Ok(s) => println!("{s}"),
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1)
        }
    }
}

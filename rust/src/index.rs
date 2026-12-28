use super::*;
use ignore::gitignore::{Gitignore, GitignoreBuilder};
use rayon::prelude::*;
use sha2::{Digest, Sha256};
use std::{collections::BTreeSet, io::Read};

pub fn is_test(p: &str) -> bool {
    let s = p.to_lowercase();
    ["/test/", "/tests/", "__tests__"].iter().any(|t| s.contains(t))
        || [".test.ts", ".test.tsx", ".test.js", ".spec.ts", ".spec.tsx", ".spec.js"]
            .iter()
            .any(|t| s.ends_with(t))
}

fn category(p: &str) -> Option<&'static str> {
    let file = p.rsplit('/').next()?;
    if is_test(p) {
        return Some("test");
    }
    if file.ends_with(".md") {
        return Some("docs");
    }
    if matches!(
        file,
        "package.json"
            | "tsconfig.json"
            | "jsconfig.json"
            | "vite.config.ts"
            | "vite.config.js"
            | "vite.config.mjs"
            | "next.config.ts"
            | "next.config.js"
            | "vitest.config.ts"
            | "vitest.config.js"
            | "jest.config.ts"
            | "jest.config.js"
            | "playwright.config.ts"
            | "playwright.config.js"
            | "eslint.config.mjs"
            | "eslint.config.js"
            | "biome.json"
            | "turbo.json"
            | "pnpm-workspace.yaml"
    ) || file.starts_with(".eslintrc")
    {
        return Some("config");
    }
    match file.rsplit_once('.')? {
        ("", _) => None,
        (_, "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "json" | "yml" | "yaml") => Some("source"),
        _ => None,
    }
}

fn walk(dir: &str, matcher: &Gitignore, out: &mut Vec<String>) -> io::Result<()> {
    for e in fs::read_dir(if dir.is_empty() { "." } else { dir })? {
        let e = e?;
        let name = e.file_name().to_string_lossy().into_owned();
        if matches!(
            name.as_str(),
            ".git" | "node_modules" | "dist" | "build" | "coverage" | ".next" | ".turbo" | ".projnavi"
        ) {
            continue;
        }
        let p = format!("{dir}{name}");
        let typ = e.file_type()?;
        if matcher.matched(&p, typ.is_dir()).is_ignore() {
            continue;
        }
        if typ.is_dir() {
            walk(&format!("{p}/"), matcher, out)?
        } else if typ.is_file() && category(&p).is_some() && e.metadata()?.len() <= 1048576 {
            out.push(p)
        }
    }
    Ok(())
}

fn digest(path: &str) -> io::Result<(String, u64)> {
    let mut f = fs::File::open(path)?;
    let mut buf = [0u8; 32768];
    let mut h = Sha256::new();
    let mut size = 0;
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        size += n as u64;
        h.update(&buf[..n]);
    }
    Ok((format!("{:x}", h.finalize()), size))
}

fn hashes(paths: &[String]) -> Result<Vec<io::Result<(String, u64)>>> {
    let n = std::thread::available_parallelism().map_or(4, usize::from).min(8);
    let pool = rayon::ThreadPoolBuilder::new().num_threads(n).build()?;
    Ok(pool.install(|| paths.par_iter().map(|p| digest(p)).collect()))
}

fn entry((hash, size): (String, u64), kind: &str) -> Json {
    json!({"hash":hash,"size":size,"category":kind})
}

pub fn time() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

fn inventory(paths: &[String]) -> Json {
    let mut counts = json!({});
    let mut dirs = BTreeSet::new();
    let mut tests = Vec::new();
    for p in paths {
        if let Some((d, _)) = p.split_once('/') {
            dirs.insert(d);
        }
        if let Some(k) = category(p) {
            counts[k] = json!(counts[k].as_u64().unwrap_or_default() + 1);
            if k == "test" {
                tests.push(p);
            }
        }
    }
    let pkg = optional("package.json")
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str::<Json>(&s).ok())
        .unwrap_or_default();
    let name = pkg["name"].as_str().filter(|n| !n.is_empty());
    let mut scripts: Vec<_> = pkg["scripts"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, v)| v.is_string())
        .map(|(k, _)| k)
        .collect();
    scripts.sort();
    let summary = [
        name.map_or("No package name detected.".into(), |n| {
            format!("Detected Node package {n}.")
        }),
        if paths.is_empty() {
            "No relevant files indexed.".into()
        } else {
            format!("Indexed {} relevant files.", paths.len())
        },
        if tests.is_empty() {
            "No test files detected.".into()
        } else {
            format!("Detected {} test files.", tests.len())
        },
    ]
    .join(" ");
    let mut v = json!({"summary":summary});
    if let Some(n) = name {
        v["packageName"] = json!(n);
    }
    if !scripts.is_empty() {
        v["packageScripts"] = json!(scripts);
    }
    v["topLevelDirectories"] = json!(dirs);
    v["fileCounts"] = counts;
    v["tests"] = json!(tests);
    v
}

pub fn onboard() -> Result<String> {
    setup::scaffold(false)?;
    let mut data = Data::load()?;
    data.load_notes()?;
    let mut matcher = GitignoreBuilder::new(".");
    if let Some(s) = optional(".gitignore")? {
        for line in s.lines() {
            matcher.add_line(None, line)?;
        }
    }
    let mut paths = vec![];
    walk("", &matcher.build()?, &mut paths)?;
    paths.sort_by(|a, b| compare(a, b));
    let mut files = json!({});
    let mut notes = json!({});
    let mut evidence = json!({});
    for (p, res) in paths.iter().zip(hashes(&paths)?) {
        match res {
            Ok(value) => files[p] = entry(value, category(p).unwrap_or("source")),
            Err(e) => eprintln!("Skipped {p}: {e}"),
        }
    }
    for n in &data.notes {
        let p = text(&n["path"]);
        notes[p] = entry(digest(p)?, "note");
    }
    for w in &data.warnings {
        let w = w.trim_start_matches(".projnavi/");
        if let Some((f, m)) = w.split_once(":line ") {
            eprintln!("{f}: {}", m.split_once(": ").map_or(m, |(_, s)| s));
        } else {
            eprintln!("{w}");
        }
    }
    let mut refs: Vec<_> = data.references().into_iter().collect();
    refs.sort_by(|a, b| compare(&a.0, &b.0));
    for (p, ids) in refs {
        if p == ".projnavi" || p.starts_with(".projnavi/") {
            continue;
        }
        let mut item = if let Some(v) = files.get(&p) {
            v.clone()
        } else {
            match digest(&p) {
                Ok(value) => entry(value, if is_test(&p) { "test" } else { "evidence" }),
                Err(e) if e.kind() == io::ErrorKind::NotFound => {
                    eprintln!("Evidence path missing during onboard: {p}");
                    continue;
                }
                Err(e) => return Err(e.into()),
            }
        };
        item["claimIds"] = json!(ids);
        evidence[p] = item;
    }
    let inv = inventory(&paths);
    let project = ".projnavi/project.md";
    let message = if fs::read_to_string(project)? == setup::PROJECT {
        fs::write(project, setup::render(&inv))?;
        notes[project] = entry(digest(project)?, "note");
        "updated .projnavi/project.md inventory"
    } else {
        "skipped .projnavi/project.md because it is user-edited"
    };
    let original = fs::read_to_string(MANIFEST)?;
    let mut old: Json = serde_json::from_str(&original)?;
    for k in ["files", "notes", "evidence"] {
        if let Some(map) = old[k].as_object_mut() {
            for item in map.values_mut() {
                if let Some(obj) = item.as_object_mut() {
                    obj.shift_remove("mtimeMs");
                }
            }
        }
    }
    let mut next = json!({
        "version": 1, "projnaviVersion": VERSION, "generatedAt": old["generatedAt"], "root": "."
    });
    next["files"] = files;
    next["notes"] = notes;
    next["evidence"] = evidence;
    next["inventory"] = inv;
    if next != old {
        next["generatedAt"] = json!(time());
    }
    let serialized = serde_json::to_string_pretty(&next)? + "\n";
    let status = if serialized == original {
        "left .projnavi/manifest.json unchanged"
    } else {
        fs::write(MANIFEST, serialized)?;
        "updated .projnavi/manifest.json"
    };
    Ok(format!(
        "{status}\nindexed {} repo files\nindexed {} notes\ntracked {} evidence paths\n{message}",
        paths.len(),
        data.notes.len(),
        next["evidence"].as_object().map_or(0, |v| v.len())
    ))
}

#[derive(Default)]
pub struct Report {
    pub groups: [Vec<(String, Vec<String>)>; 3],
    pub stale: BTreeSet<String>,
    pub missing: bool,
}

pub fn verify(data: &Data, manifest: &Json) -> Result<Report> {
    let mut r = Report::default();
    if manifest.is_null() {
        r.missing = true;
        return Ok(r);
    }
    let mut refs = data.references();
    let mut entries = HashMap::new();
    for key in ["files", "notes", "evidence"] {
        for (p, v) in manifest[key].as_object().into_iter().flatten() {
            if let Some(hash) = v["hash"].as_str() {
                let p = metadata::normalize(p);
                entries.insert(p.clone(), hash);
                refs.entry(p)
                    .or_default()
                    .extend(strings(&v["claimIds"]).into_iter().map(String::from));
            }
        }
    }
    let mut targets: Vec<_> = refs.keys().cloned().collect();
    targets.sort_by(|a, b| compare(a, b));
    let tracked: Vec<_> = targets.iter().filter(|p| entries.contains_key(*p)).cloned().collect();
    let mut results = hashes(&tracked)?.into_iter();
    for p in targets {
        let ids = refs.remove(&p).unwrap_or_default();
        let Some(known) = entries.get(&p) else {
            r.groups[2].push((
                format!("{p} is referenced but not tracked in manifest.json. Run projnavi onboard."),
                ids,
            ));
            continue;
        };
        let (kind, msg) = match results.next().ok_or("Missing file result")? {
            Ok((hash, _)) if hash == *known => continue,
            Ok(_) => (0, format!("{p} changed since manifest generation.")),
            Err(e) if e.kind() == io::ErrorKind::NotFound => (1, format!("{p} is missing.")),
            Err(e) => return Err(e.into()),
        };
        r.stale.extend(ids.iter().cloned());
        r.groups[kind].push((msg, ids));
    }
    Ok(r)
}

impl Report {
    pub fn render(&self, data: &Data, lenient: bool) -> Result<String> {
        let message = if self.missing {
            "manifest.json not found. Run `projnavi onboard`.".into()
        } else if self.groups.iter().all(Vec::is_empty) {
            return Ok("All tracked projnavi data is fresh.".into());
        } else {
            let mut sections: Vec<_> = ["Changed files", "Missing files", "Untracked referenced files"]
                .iter()
                .zip(&self.groups)
                .map(|(k, g)| list(k, g.iter().map(|(m, _)| m.clone())))
                .collect();
            sections.push(list("Claims with stale evidence", self.stale.clone()));
            if !data.warnings.is_empty() {
                sections.push(list("Warnings", data.warnings.clone()));
            }
            sections.join("\n")
        };
        if lenient { Ok(message) } else { Err(message.into()) }
    }
}

use super::*;
#[derive(Default)]
pub struct Data {
    pub claims: Vec<Json>,
    pub terms: Vec<Json>,
    pub notes: Vec<Json>,
    pub warnings: Vec<String>,
}

fn valid_list(v: &Json) -> bool {
    v.is_array() && array(v).iter().all(Json::is_string)
}

fn validate(v: &Json) -> std::result::Result<(), String> {
    if !v.is_object() {
        return Err("Claim line must be a JSON object.".into());
    }
    let id = text(&v["id"]);
    if id.trim().is_empty() {
        return Err("Claim id must be a non-empty string.".into());
    }
    if !matches!(
        text(&v["type"]),
        "module" | "flow" | "route" | "test" | "command" | "risk" | "concept" | "note"
    ) {
        return Err(format!("Claim {id} has invalid type."));
    }
    if text(&v["claim"]).trim().is_empty() {
        return Err(format!("Claim {id} must include a non-empty claim string."));
    }
    for k in ["topics", "keywords", "paths"] {
        if !valid_list(&v[k]) {
            return Err(format!("Claim {id} {k} must be an array of strings."));
        }
    }
    if !v["evidence"].is_array() {
        return Err(format!("Claim {id} evidence must be an array."));
    }
    for (i, e) in array(&v["evidence"]).iter().enumerate() {
        let name = format!("Claim {id} evidence item {}", i + 1);
        if text(&e["path"]).trim().is_empty() {
            return Err(format!("{name} must include a path."));
        }
        if let Some(lines) = e.get("lines")
            && (array(lines).len() != 2 || !array(lines).iter().all(Json::is_number))
        {
            return Err(format!("{name} lines must be [start, end]."));
        }
        if e.get("note").is_some_and(|n| !n.is_string()) {
            return Err(format!("{name} note must be a string."));
        }
    }
    if !v["confidence"].as_f64().is_some_and(|x| (0.0..=1.0).contains(&x)) {
        return Err(format!("Claim {id} confidence must be between 0 and 1."));
    }
    if !matches!(text(&v["source"]), "manual" | "static-scan" | "ai-inferred") {
        return Err(format!("Claim {id} has invalid source."));
    }
    let ts = text(&v["updatedAt"]);
    if chrono::DateTime::parse_from_rfc3339(ts).is_err() && ts.parse::<chrono::NaiveDate>().is_err() {
        return Err(format!("Claim {id} updatedAt must be an ISO timestamp string."));
    }
    Ok(())
}

impl Data {
    pub fn load() -> Result<Self> {
        let mut data = Self::default();
        let mut ids = HashSet::new();
        for (i, line) in optional(".projnavi/claims.jsonl")?
            .unwrap_or_default()
            .lines()
            .enumerate()
        {
            if line.trim().is_empty() {
                continue;
            }
            let parsed = serde_json::from_str::<Json>(line)
                .map_err(|_| "Invalid JSON in claims.jsonl.".to_owned())
                .and_then(|v| {
                    validate(&v)?;
                    let id = text(&v["id"]);
                    if !ids.insert(id.to_owned()) {
                        return Err(format!("Duplicate claim id {id}; keeping first occurrence."));
                    }
                    Ok(v)
                });
            match parsed {
                Ok(v) => data.claims.push(v),
                Err(msg) => data
                    .warnings
                    .push(format!(".projnavi/claims.jsonl:line {}: {msg}", i + 1)),
            }
        }
        if let Some(raw) = optional(".projnavi/glossary.json")? {
            let mut warn = |msg: String| data.warnings.push(format!(".projnavi/glossary.json: {msg}"));
            match serde_json::from_str::<Json>(&raw) {
                Err(_) => warn("glossary.json contains invalid JSON.".into()),
                Ok(v) if !v.is_object() => warn("glossary.json must contain a JSON object.".into()),
                Ok(v) if !v["terms"].is_array() => warn("glossary.json terms must be an array.".into()),
                Ok(v) => {
                    for (i, t) in array(&v["terms"]).iter().enumerate() {
                        let name = text(&t["term"]);
                        if name.trim().is_empty() {
                            warn(format!("Glossary term {} must include a non-empty term.", i + 1))
                        } else if ["aliases", "mapsTo", "topics", "paths"]
                            .iter()
                            .any(|k| !valid_list(&t[*k]))
                        {
                            warn(format!("Glossary term {name} has invalid array fields."))
                        } else if t.get("notes").is_some_and(|v| !v.is_string()) {
                            warn(format!("Glossary term {name} notes must be a string."))
                        } else {
                            data.terms.push(t.clone())
                        }
                    }
                }
            }
        }
        Ok(data)
    }
    pub fn load_notes(&mut self) -> Result<()> {
        let mut paths = vec![".projnavi/project.md".to_owned()];
        for dir in [".projnavi/modules", ".projnavi/flows"] {
            if !Path::new(dir).exists() {
                continue;
            }
            let mut found = Vec::new();
            for item in fs::read_dir(dir)? {
                let item = item?;
                let name = item.file_name().to_string_lossy().into_owned();
                if item.file_type()?.is_file() && name.ends_with(".md") {
                    found.push(format!("{dir}/{name}"));
                }
            }
            found.sort_by(|a, b| compare(a, b));
            paths.extend(found);
        }
        for path in paths {
            if let Some(body) = optional(&path)? {
                let title = body
                    .lines()
                    .find_map(|line| line.strip_prefix("# "))
                    .map(str::trim)
                    .unwrap_or("Untitled note");
                self.notes.push(json!({"path":path,"body":body,"title":title}));
            }
        }
        Ok(())
    }
    pub fn references(&self) -> HashMap<String, Vec<String>> {
        let mut refs: HashMap<String, Vec<String>> = HashMap::new();
        for item in self.claims.iter().chain(&self.terms) {
            for path in strings(&item["paths"])
                .into_iter()
                .chain(array(&item["evidence"]).iter().map(|e| text(&e["path"])))
            {
                let ids = refs.entry(normalize(path)).or_default();
                if let Some(id) = item["id"].as_str() {
                    ids.push(id.to_owned());
                }
            }
        }
        for ids in refs.values_mut() {
            ids.sort();
            ids.dedup();
        }
        refs
    }
}

pub fn normalize(path: &str) -> String {
    let path = path.replace('\\', "/");
    let mut parts = Vec::new();
    for p in path.split('/') {
        match p {
            "" | "." => {}
            ".." if parts.last().is_some_and(|s| *s != "..") => {
                parts.pop();
            }
            _ => parts.push(p),
        }
    }
    format!("{}{}", if path.starts_with('/') { "/" } else { "" }, parts.join("/"))
}

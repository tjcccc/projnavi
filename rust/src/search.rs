use super::*;
use index::{Report, is_test};
const DISCLAIMER: &str =
    "This task brief is navigation advice, not ground truth. Verify source files and tests before editing.";
fn tokens(s: &str) -> impl Iterator<Item = &str> {
    s.split(|c: char| !c.is_ascii_alphanumeric() && !matches!(c, '_' | '/' | '-'))
        .map(|s| s.trim_start_matches(['_', '/', '-']))
        .filter(|s| s.len() > 1)
}

fn unique<T: Eq + std::hash::Hash + Clone>(v: impl IntoIterator<Item = T>) -> Vec<T> {
    let mut seen = HashSet::new();
    v.into_iter().filter(|x| seen.insert(x.clone())).collect()
}

struct Query {
    phrase: String,
    tokens: Vec<String>,
}

impl Query {
    fn new(task: &str) -> Self {
        let phrase = task.to_lowercase();
        let tokens = unique(tokens(&phrase).map(String::from));
        Self { phrase, tokens }
    }
    fn exact(&self, s: &str, both: bool) -> bool {
        let s = s.to_lowercase();
        (!self.phrase.trim().is_empty() && s.contains(self.phrase.trim()))
            || (both && !s.trim().is_empty() && self.phrase.contains(s.trim()))
    }
    fn overlap(&self, s: &str) -> Vec<String> {
        let lower = s.to_lowercase();
        let words: HashSet<_> = tokens(&lower).collect();
        self.tokens
            .iter()
            .filter(|s| words.contains(s.as_str()))
            .cloned()
            .collect()
    }
}

pub fn notes(d: &Data, task: &str) -> String {
    let q = Query::new(task);
    let mut sections = vec![format!("Topic: {task}")];
    for (title, items, key) in [
        ("Notes", &d.notes, "path"),
        ("Glossary", &d.terms, "term"),
        ("Claims", &d.claims, "id"),
    ] {
        let mut rows = vec![];
        for v in items {
            let first = text(&v[key]);
            let join = |k: &str| strings(&v[k]).join(" ");
            let (fields, extra, desc) = match key {
                "path" => (
                    vec![text(&v["title"]).to_owned(), text(&v["body"]).to_owned()],
                    3 * usize::from(q.exact(text(&v["body"]), false)),
                    text(&v["title"]).to_owned(),
                ),
                "term" => (
                    vec![first.into(), join("aliases"), join("topics")],
                    5 * usize::from(strings(&v["aliases"]).iter().any(|s| q.exact(s, false))),
                    {
                        let m = strings(&v["mapsTo"]).join(", ");
                        if m.is_empty() { "no mappings".into() } else { m }
                    },
                ),
                _ => (
                    vec![text(&v["claim"]).into(), join("topics"), join("keywords")],
                    0,
                    text(&v["claim"]).to_owned(),
                ),
            };
            let score = extra + 5 * usize::from(q.exact(&fields[0], false)) + q.overlap(&fields.join(" ")).len();
            if score > 0 {
                rows.push((score, first, desc))
            }
        }
        rows.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| compare(a.1, b.1)));
        sections.push(list(title, rows.iter().take(10).map(|(_, k, v)| format!("{k} - {v}"))));
    }
    if !d.warnings.is_empty() {
        sections.push(list("Warnings", d.warnings.clone()));
    }
    sections.join("\n")
}

struct Hit<'a> {
    record: &'a Json,
    score: f64,
    reason: String,
}

struct Field(&'static str, f64, f64, &'static str);
fn rank<'a>(q: &Query, rows: &'a [Json], key: &str, fields: &[Field], report: &Report) -> Vec<Hit<'a>> {
    let mut hits = vec![];
    for row in rows {
        let mut reasons = Vec::new();
        let mut score = 0.;
        let mut matched = vec![];
        for Field(name, bonus, weight, reason) in fields {
            let v = &row[*name];
            let parts = if v.is_string() { vec![text(v)] } else { strings(v) };
            if *bonus > 0. && parts.iter().any(|p| q.exact(p, !matches!(*name, "claim" | "body"))) {
                score += bonus;
                reasons.push(reason.to_string());
            }
            let m = q.overlap(&parts.join(" "));
            score += m.len() as f64 * weight;
            matched.extend(m);
        }
        let exact = reasons.iter().any(|s| s.contains("exact phrase"));
        let matched = unique(matched);
        if !matched.is_empty() {
            reasons.push(format!("matched tokens: {}", matched.join(", ")))
        }
        if key == "id" {
            score *= 0.5 + row["confidence"].as_f64().unwrap_or_default() * 0.5;
            if report.stale.contains(text(&row["id"])) {
                score *= 0.25;
                reasons.push("stale evidence penalty".into());
            }
        }
        if if exact {
            score >= 4.
        } else if q.tokens.len() <= 1 {
            score >= 3.
        } else {
            score >= 6. && matched.len() >= 2
        } {
            hits.push(Hit {
                record: row,
                score,
                reason: reasons.join("; "),
            })
        }
    }
    hits.sort_by(|a, b| {
        b.score
            .total_cmp(&a.score)
            .then_with(|| compare(text(&a.record[key]), text(&b.record[key])))
    });
    hits
}

fn read_first(claims: &[Hit], terms: &[Hit], notes: &[Hit], limit: usize) -> Vec<Json> {
    let best = claims.first().map_or(0., |h| h.score);
    let (leading, support): (Vec<_>, Vec<_>) = notes
        .iter()
        .filter(|h| {
            if h.reason.contains("exact phrase in note title") {
                h.score >= best * 0.75
            } else {
                h.reason.contains("exact phrase in note body") && h.score > best
            }
        })
        .partition(|h| h.score > best * 1.25);
    let note = |h: &Hit| json!({"path":h.record["path"],"reason":h.reason,"kind":"note"});
    let mut items: Vec<_> = leading.into_iter().take(2).map(note).collect();
    for h in claims.iter().take(8) {
        let v = h.record;
        for p in strings(&v["paths"])
            .into_iter()
            .chain(array(&v["evidence"]).iter().map(|e| text(&e["path"])))
        {
            items.push(json!({"path":p,"reason":format!("supports {}",text(&v["id"])),"kind":"file"}));
        }
    }
    for h in terms.iter().take(5) {
        for p in strings(&h.record["paths"]) {
            items.push(json!({"path":p,"reason":format!("mapped from glossary term {}",text(&h.record["term"])),"kind":"file"}));
        }
    }
    if items.iter().any(|v| v["kind"] == "file") {
        items.extend(support.into_iter().take(2).map(note))
    } else {
        items.extend(notes.iter().take(4).map(note))
    }
    let mut seen = HashSet::new();
    items
        .into_iter()
        .filter(|v| seen.insert(v["path"].clone()))
        .take(limit)
        .collect()
}

fn suggested<'a>(q: &Query, claims: &[Hit<'a>], manifest: &'a Json) -> Vec<&'a str> {
    let mut tests = vec![];
    for h in claims {
        let v = h.record;
        tests.extend(
            strings(&v["paths"])
                .into_iter()
                .filter(|p| v["type"] == "test" || is_test(p)),
        );
        tests.extend(
            array(&v["evidence"])
                .iter()
                .map(|e| text(&e["path"]))
                .filter(|p| is_test(p)),
        );
    }
    let mut ranked = vec![];
    for p in strings(&manifest["inventory"]["tests"]) {
        let score = 5 * usize::from(q.exact(p, false)) + q.overlap(p).len() * 2;
        if score >= 2 {
            ranked.push((score, p))
        }
    }
    ranked.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| compare(a.1, b.1)));
    tests.extend(ranked.iter().map(|r| r.1));
    let mut result = unique(tests);
    result.truncate(5);
    result
}

fn evidence(claims: &[Hit]) -> Vec<Json> {
    let mut result = vec![];
    for hit in claims.iter().take(6) {
        let v = hit.record;
        let base = json!({"claimId":v["id"],"claim":v["claim"],"source":v["source"],"confidence":v["confidence"]});
        let refs = array(&v["evidence"]);
        if refs.is_empty() {
            result.push(base);
            continue;
        }
        for item in refs.iter().take(2) {
            let mut e = base.clone();
            for k in ["path", "lines", "note"] {
                if !item[k].is_null() && item[k] != "" {
                    e[k] = item[k].clone()
                }
            }
            result.push(e);
        }
    }
    result.truncate(8);
    result
}

pub fn guide(d: &Data, task: &str, limit: usize, manifest: &Json, report: &Report, as_json: bool) -> Result<String> {
    let q = Query::new(task);
    let claims = rank(
        &q,
        &d.claims,
        "id",
        &[
            Field("claim", 8., 2., "exact phrase in claim"),
            Field("keywords", 10., 3., "exact phrase in keyword"),
            Field("topics", 6., 3., "topic match"),
            Field("paths", 0., 2., ""),
        ],
        report,
    );
    let terms = rank(
        &q,
        &d.terms,
        "term",
        &[
            Field("term", 10., 3., "exact phrase in glossary term"),
            Field("aliases", 10., 3., "exact phrase in glossary alias"),
            Field("topics", 5., 2., "glossary topic match"),
            Field("mapsTo", 0., 1., ""),
            Field("paths", 0., 2., ""),
        ],
        report,
    );
    let notes = rank(
        &q,
        &d.notes,
        "path",
        &[
            Field("title", 7., 2., "exact phrase in note title"),
            Field("body", 4., 0.75, "exact phrase in note body"),
        ],
        report,
    );
    let top = claims
        .iter()
        .chain(&terms)
        .chain(&notes)
        .map(|h| h.score)
        .fold(0., f64::max);
    let mut warnings = d.warnings.clone();
    let confidence = claims
        .first()
        .and_then(|h| h.record["confidence"].as_f64())
        .unwrap_or(0.65);
    let score = if top == 0. {
        warnings.push("No high-precision projnavi matches found for this task.".into());
        0.
    } else {
        (((top / 24. * 0.65 + confidence * 0.35) * 100.).round() / 100.).min(0.95)
    };
    let label = if top == 0. {
        "none"
    } else if score >= 0.75 {
        "high"
    } else if score >= 0.5 {
        "medium"
    } else {
        "low"
    };
    let ids: HashSet<_> = claims.iter().map(|h| text(&h.record["id"])).collect();
    let mut stale: Vec<_> = report
        .groups
        .iter()
        .flatten()
        .filter(|(_, refs)| refs.is_empty() || refs.iter().any(|id| ids.contains(id.as_str())))
        .map(|(msg, _)| msg.as_str())
        .collect();
    if report.missing {
        stale.push("manifest.json was not found. Run `projnavi onboard` before trusting freshness signals.")
    }
    let mut concepts = vec![];
    for h in terms.iter().take(6) {
        concepts.push(text(&h.record["term"]));
        concepts.extend(strings(&h.record["mapsTo"]));
        concepts.extend(strings(&h.record["topics"]));
    }
    for h in claims.iter().take(6) {
        concepts.extend(strings(&h.record["topics"]));
    }
    let mut concepts = unique(concepts.into_iter().filter(|s| !s.trim().is_empty()));
    concepts.truncate(8);
    let first = read_first(&claims, &terms, &notes, limit);
    let relevant: Vec<_> = notes
        .iter()
        .take(5)
        .map(|h| json!({"path":h.record["path"],"title":h.record["title"],"reason":h.reason}))
        .collect();
    let tests = suggested(&q, &claims, manifest);
    let evidence = evidence(&claims);
    if as_json {
        let numeric = if score == 0. { json!(0) } else { json!(score) };
        return Ok(serde_json::to_string_pretty(
            &json!({"task":task,"confidence":{"label":label,"score":numeric},"readFirst":first,"relevantNotes":relevant,"relevantConcepts":concepts,"suggestedTests":tests,"warnings":warnings,"staleDataWarnings":stale,"evidence":evidence,"disclaimer":DISCLAIMER}),
        )?);
    }
    Ok([
        format!("Task: {task}\nConfidence: {label} ({score:.2})"),
        list(
            "Read first",
            first
                .iter()
                .map(|v| format!("{} - {}", text(&v["path"]), text(&v["reason"]))),
        ),
        list(
            "Relevant notes",
            relevant
                .iter()
                .map(|v| format!("{} - {}; {}", text(&v["path"]), text(&v["title"]), text(&v["reason"]))),
        ),
        list("Relevant concepts", concepts.into_iter().map(String::from)),
        list("Suggested tests", tests.into_iter().map(String::from)),
        list("Warnings", warnings),
        list("Stale data warnings", stale.into_iter().map(String::from)),
        list(
            "Evidence",
            evidence.iter().map(|e| {
                let mut loc = e["path"].as_str().unwrap_or("no evidence path").to_string();
                if let Some(lines) = e["lines"].as_array() {
                    loc += &format!(":{}-{}", lines[0], lines[1]);
                }
                format!(
                    "{} ({}, {:.2}) - {} - {}",
                    text(&e["claimId"]),
                    text(&e["source"]),
                    e["confidence"].as_f64().unwrap_or_default(),
                    loc,
                    text(&e["claim"])
                )
            }),
        ),
        DISCLAIMER.into(),
    ]
    .join("\n"))
}

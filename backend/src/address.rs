//! Addresses, by the same rules as the page's `address.ts`.

const SEARCH_URL: &str = "https://www.google.com/search?q=";

/// Whether a view may be sent to `value`: `http` or `https`, with a host.
pub fn is_web_address(value: &str) -> bool {
    let Some(rest) = after_scheme(value) else { return false };
    !value.chars().any(|c| c.is_whitespace() || c.is_control()) && !host_part(rest).is_empty()
}

fn after_scheme(value: &str) -> Option<&str> {
    ["https://", "http://"].iter().find_map(|scheme| {
        let head = value.get(..scheme.len())?;
        head.eq_ignore_ascii_case(scheme).then(|| &value[scheme.len()..])
    })
}

/// The host and port of what follows the scheme, without any sign-in in it.
fn host_part(rest: &str) -> &str {
    let authority = rest.split(['/', '?', '#', '\\']).next().unwrap_or("");
    authority.rsplit('@').next().unwrap_or("")
}

/// The host (with a port when it names one), for a short label.
pub fn host_of(address: &str) -> String {
    after_scheme(address).map(|rest| host_part(rest).to_ascii_lowercase()).unwrap_or_default()
}

/// Whether the address carries a user name or password before its host.
pub fn has_sign_in(address: &str) -> bool {
    after_scheme(address)
        .and_then(|rest| rest.split(['/', '?', '#', '\\']).next())
        .is_some_and(|authority| authority.contains('@'))
}

/// Two spellings of one address: a trailing slash does not make another page.
pub fn same_address(a: &str, b: &str) -> bool {
    a.trim_end_matches('/') == b.trim_end_matches('/')
}

/// Parameters that say who sent somebody to a page, or let somebody in. Notes are kept, and shared, without them.
fn personal(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    name.starts_with("utm_")
        || matches!(name.as_str(), "gclid" | "fbclid" | "msclkid" | "dclid" | "igshid" | "mc_eid" | "mc_cid" | "_ga" | "_gl")
        || matches!(
            name.as_str(),
            "token" | "access_token" | "id_token" | "auth" | "session" | "sessionid" | "sid" | "phpsessid" | "jsessionid" | "sig" | "signature" | "password" | "code"
        )
}

/// The page a note belongs to, for `address`: without the place inside the page and without `personal` parameters. A
/// fragment that is itself an address (`#/inbox`) names another page and stays. `None`: no note is kept there.
pub fn note_page(address: &str) -> Option<String> {
    if !is_web_address(address) || has_sign_in(address) || address.len() > 8_192 {
        return None;
    }
    let (whole, fragment) = address.split_once('#').unwrap_or((address, ""));
    let (path, query) = whole.split_once('?').unwrap_or((whole, ""));
    let rest = after_scheme(path)?;
    let host = host_part(rest);
    let scheme = path[..path.len() - rest.len()].to_ascii_lowercase();
    let mut page = format!("{scheme}{}{}", host.to_ascii_lowercase(), &rest[host.len()..]);
    if rest.len() == host.len() {
        page.push('/');
    }
    let kept: Vec<&str> = query.split('&').filter(|part| !part.is_empty() && !personal(part.split('=').next().unwrap_or(""))).collect();
    if !kept.is_empty() {
        page.push('?');
        page.push_str(&kept.join("&"));
    }
    if fragment.starts_with('/') || fragment.starts_with("!/") {
        page.push('#');
        page.push_str(fragment.split('?').next().unwrap_or(fragment));
    }
    Some(page)
}

/// The address a tab has for everybody who uses the Browser, for the one it is at. `None`: the tab stays with its
/// person, because the address holds a sign-in or means another computer elsewhere.
pub fn common_address(address: &str) -> Option<String> {
    let page = note_page(address)?;
    let host = host_of(&page);
    let name = if host.starts_with('[') { host.split(']').next().unwrap_or("").trim_start_matches('[') } else { host.split(':').next().unwrap_or("") };
    let own = name == "localhost" || name.ends_with(".localhost") || name.starts_with("127.") || matches!(name, "0.0.0.0" | "::1");
    (!own).then_some(page)
}

/// The address a Browser's `url` setting means, or `None` for nothing.
pub fn to_address(input: &str) -> Option<String> {
    let text = input.trim();
    if text.is_empty() {
        return None;
    }
    if after_scheme(text).is_some() {
        return is_web_address(text).then(|| text.to_owned());
    }
    if !text.contains(char::is_whitespace) {
        let host = text.split(['/', '?', '#']).next().unwrap_or("");
        let name = host.split(':').next().unwrap_or("").to_ascii_lowercase();
        let numeric = name.split('.').count() == 4 && name.split('.').all(|part| !part.is_empty() && part.len() <= 3 && part.bytes().all(|b| b.is_ascii_digit()));
        if name == "localhost" || numeric {
            return Some(format!("http://{text}"));
        }
        let last = name.rsplit('.').next().unwrap_or("");
        if name.contains('.') && last.len() >= 2 && last.bytes().all(|b| b.is_ascii_alphabetic()) {
            return Some(format!("https://{text}"));
        }
    }
    Some(format!("{SEARCH_URL}{}", percent_encode(text)))
}

/// `encodeURIComponent`.
fn percent_encode(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')' => out.push(byte as char),
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_addresses_with_a_host() {
        assert!(is_web_address("https://a.example/x?y=1"));
        assert!(is_web_address("HTTP://localhost:10033"));
        for refused in ["ftp://a.example", "javascript:alert(1)", "https://", "https:///x", "a.example", "https://a b/", "https://a.example/\n"] {
            assert!(!is_web_address(refused), "{refused}");
        }
    }

    #[test]
    fn the_host_leaves_out_a_sign_in() {
        assert_eq!(host_of("https://User:pw@A.example:8443/x@y"), "a.example:8443");
        assert!(has_sign_in("https://user:pw@a.example/"));
        assert!(!has_sign_in("https://a.example/x@y"));
    }

    #[test]
    fn a_note_names_the_page_and_nobody() {
        let page = |address| note_page(address).unwrap();
        assert_eq!(page("HTTPS://Desk.example"), "https://desk.example/");
        assert_eq!(page("https://desk.example/A?b=1&utm_source=x&Token=s&c=2#price"), "https://desk.example/A?b=1&c=2");
        assert_eq!(page("https://app.example/#/inbox?token=s"), "https://app.example/#/inbox");
        for refused in ["https://me:pw@desk.example/", "file:///x", "desk.example"] {
            assert_eq!(note_page(refused), None, "{refused}");
        }
    }

    #[test]
    fn a_setting_is_read_as_the_page_reads_it() {
        assert_eq!(to_address(" "), None);
        assert_eq!(to_address("localhost:3000/x").as_deref(), Some("http://localhost:3000/x"));
        assert_eq!(to_address("127.0.0.1").as_deref(), Some("http://127.0.0.1"));
        assert_eq!(to_address("a.example/x").as_deref(), Some("https://a.example/x"));
        assert_eq!(to_address("standing desk").as_deref(), Some("https://www.google.com/search?q=standing%20desk"));
    }
}

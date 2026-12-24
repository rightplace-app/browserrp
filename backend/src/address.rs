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
    fn a_setting_is_read_as_the_page_reads_it() {
        assert_eq!(to_address(" "), None);
        assert_eq!(to_address("localhost:3000/x").as_deref(), Some("http://localhost:3000/x"));
        assert_eq!(to_address("127.0.0.1").as_deref(), Some("http://127.0.0.1"));
        assert_eq!(to_address("a.example/x").as_deref(), Some("https://a.example/x"));
        assert_eq!(to_address("standing desk").as_deref(), Some("https://www.google.com/search?q=standing%20desk"));
    }
}

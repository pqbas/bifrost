//! Which URLs the window may load and which ones go to the default browser.
//! The window shows only the bundled splash and the app's own server (exact scheme, host and port);
//! links elsewhere open outside only when they are plain http or https, so a Terraform output or a repo
//! URL can never hand `open` a `file:`, `smb:` or another app's scheme.

use tauri::Url;

/// What to do with a navigation or a new-window request.
#[derive(Debug, PartialEq, Eq)]
pub enum Decision {
    /// Load it in the window.
    Stay,
    /// Hand it to the default browser.
    Browser,
    /// Drop it.
    Block,
}

/// The splash page served by Tauri's own protocol (`tauri://localhost` on macOS, `http(s)://tauri.localhost` elsewhere).
fn is_splash(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost") && url.port().is_none(),
        _ => false,
    }
}

/// Same scheme, host and port as the server that `bifrost app-start` returned.
pub fn same_origin(url: &Url, server: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url.scheme() == server.scheme()
        && url.host_str().is_some()
        && url.host_str() == server.host_str()
        && url.port_or_known_default() == server.port_or_known_default()
}

/// A `blob:` URL created by a page of the app's own server.
fn own_blob(url: &Url, server: Option<&Url>) -> bool {
    url.scheme() == "blob" && server.is_some_and(|s| Url::parse(url.path()).is_ok_and(|inner| same_origin(&inner, s)))
}

/// Navigations inside the window: the splash and the app's own server stay, other http(s) go to the browser.
pub fn navigation(url: &Url, server: Option<&Url>) -> Decision {
    if is_splash(url) || server.is_some_and(|s| same_origin(url, s)) || own_blob(url, server) {
        Decision::Stay
    } else {
        external(url)
    }
}

/// Links that would open a new window (`target="_blank"`): never a new window, only the browser for http(s).
pub fn external(url: &Url) -> Decision {
    if matches!(url.scheme(), "http" | "https") && url.host_str().is_some_and(|h| !h.is_empty()) && url.username().is_empty() && url.password().is_none() {
        Decision::Browser
    } else {
        Decision::Block
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    const SERVER: &str = "http://127.0.0.1:47210";

    #[test]
    fn the_splash_and_the_own_server_stay() {
        let s = u(SERVER);
        assert_eq!(navigation(&u("tauri://localhost/index.html"), None), Decision::Stay);
        assert_eq!(navigation(&u("http://tauri.localhost/index.html"), None), Decision::Stay);
        assert_eq!(navigation(&u("http://127.0.0.1:47210/projects/abc?x=1"), Some(&s)), Decision::Stay);
        assert_eq!(navigation(&u("blob:http://127.0.0.1:47210/1b2c"), Some(&s)), Decision::Stay);
    }

    #[test]
    fn other_local_ports_and_hosts_are_not_the_app() {
        let s = u(SERVER);
        assert_eq!(navigation(&u("http://127.0.0.1:4000/"), Some(&s)), Decision::Browser);
        assert_eq!(navigation(&u("http://localhost:47210/"), Some(&s)), Decision::Browser);
        assert_eq!(navigation(&u("https://127.0.0.1:47210/"), Some(&s)), Decision::Browser);
        assert_eq!(navigation(&u("http://127.0.0.1:47210/"), None), Decision::Browser);
        assert_eq!(navigation(&u("blob:http://127.0.0.1:4000/1b2c"), Some(&s)), Decision::Block);
        assert_eq!(navigation(&u("tauri://evil/index.html"), Some(&s)), Decision::Block);
    }

    #[test]
    fn only_http_and_https_reach_the_browser() {
        let s = u(SERVER);
        assert_eq!(external(&u("https://abc.execute-api.us-east-1.amazonaws.com/prod")), Decision::Browser);
        assert_eq!(external(&u("https://github.com/acme/repo")), Decision::Browser);
        for bad in [
            "file:///etc/passwd",
            "file:///Applications/Calculator.app",
            "smb://attacker.example/share",
            "afp://host/share",
            "ftp://host/file",
            "vnc://host",
            "x-apple.systempreferences:com.apple.preference.security",
            "javascript:alert(1)",
            "data:text/html,<script>alert(1)</script>",
            "about:blank",
            "https://user:pass@example.com/",
        ] {
            assert_eq!(external(&u(bad)), Decision::Block, "{bad}");
            assert_eq!(navigation(&u(bad), Some(&s)), Decision::Block, "{bad}");
        }
    }
}

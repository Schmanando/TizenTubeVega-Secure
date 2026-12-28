# Security Architecture & Hardening Summary

This document summarizes the security controls enforced across `vega-app/`, `mods/`, legacy `standalone/`/`service/` components, and the CI/CD pipeline.

## 1. Vega OS WebView Hardening (`vega-app/`)

- **Strict HTTPS Enforcement (`mixedContentMode="never"`)**: Disallows passive and active HTTP cleartext subresources inside HTTPS sessions, preventing local network MITM downgrade attacks.
- **Navigation & Origin Allowlist (`vega-app/src/urlPolicy.ts`)**:
  - Custom dependency-free RFC-3986 HTTPS parser immune to React Native `URL` polyfill limitations, backslash authority confusion (`https://evil\@youtube.com`), embedded userinfo (`@`), raw IP literals, and non-443 ports.
  - Only allows `https:` navigations to official YouTube and Google sign-in domains (`youtube.com`, `google.com`, `googlevideo.com`, `ytimg.com`, `gstatic.com`, `ggpht.com`, `googleusercontent.com`, `googleapis.com`, `youtube-nocookie.com`) and `about:blank`.
  - Blocks `http:`, `javascript:`, `data:`, `file:`, `intent:`, and third-party domains.
- **TLS Certificate Error Rejection (`onSslError`)**: Always invokes `callback.cancel()` on TLS/SSL validation errors and displays a native security alert screen on main-frame failures.
- **Device & Filesystem Isolation**:
  - `allowFileAccess={false}`, `allowJavaScriptInBackground={false}`, `thirdPartyCookiesEnabled={false}`.
  - `onPermissionRequest` unconditionally calls `request.deny()` (blocks camera/microphone/geolocation).
  - `onClientCertAuthentication` unconditionally calls `callback.cancel()`.
  - `manifest.toml` omits `com.amazon.privilege.security.file-sharing`.
- **Single-Use Self-Locking Trusted Types Injection (`vega-app/src/injectionBootstrap.ts`)**:
  - Userscript injection only runs on `youtube.com` / `*.youtube.com` (explicitly excluded on `accounts.google.com` and `accounts.youtube.com`).
  - Uses a randomized per-injection non-enumerable staging key (`__tt_buf_<128-bit-nonce>`), validates exact chunk count and total length, and deletes the buffer immediately in `try`/`finally` so no 800+ KB payload remains on `window`.
  - Never registers a pass-through `default` Trusted Types policy with `createHTML` or `createScriptURL`. Instead, uses a single-use `createScript`-only policy that permanently locks itself after evaluating the bundled script once.

## 2. Userscript Hardening (`mods/`)

- **Zero `innerHTML` DOM XSS Sinks**: Replaced `innerHTML` in `mods/ui/ui.js` with safe DOM API construction (`createElement` / `textContent`), enforced automatically at build time by `scripts/sync-userscript.mjs`.
- **CSS Injection & Memory Leak Prevention (`mods/ui/theme.js`)**: Validates theme colors against strict hex/RGB/HSL/named-color patterns and updates a bounded marker block instead of infinitely appending styles.
- **Prototype Pollution & First-Boot Crash Fixes (`mods/config.js`, `mods/ui/disableWhosWatching.js`)**:
  - Guards `localStorage` JSON parsing against `null`/primitive payloads and blocks `__proto__`, `constructor`, and `prototype` keys.
  - Fixes an uncaught `JSON.parse(undefined)` crash on first launch in `disableWhosWatching.js`.
- **Strict Domain & Parameter Validation (`mods/features/`)**:
  - Fixes suffix-matching bypasses (`endsWith('.domain')`) in `standaloneUserscript.js`.
  - Validates YouTube video IDs (`/^[A-Za-z0-9_-]{6,20}$/`) and URL-encodes parameters before calling SponsorBlock/DeArrow APIs.
  - Restricts `UPDATE_DOWNLOAD` URLs strictly to official HTTPS GitHub release assets.
- **Patched Runtime Dependencies**: Upgraded `i18next` to `>=26.3.4` (resolving `GHSA-6jcc-5g8w-32mx`).

## 3. Supply-Chain & CI/CD Security (`.github/workflows/`, `update-tizentube.sh`)

- **Cryptographic Tarball Verification (`update-tizentube.sh`)**: Validates strict semver, uses `mktemp -d` with automatic cleanup, fetches metadata directly from `registry.npmjs.org`, and verifies the **SHA-512 `dist.integrity`** hash before extracting `userScript.js`.
- **Least-Privilege GitHub Actions (`build.yml`, `check-tizentube.yml`)**:
  - Default `permissions: contents: read` and `persist-credentials: false` so `GITHUB_TOKEN` is never persisted into `.git/config` inside the third-party SDK container.
  - Runs TypeScript check, ESLint, and Jest security tests in an isolated `verify` job before building `.vpkg`.
  - Publishes `SHA256SUMS.txt` alongside release `.vpkg` assets.

## 4. Legacy Tizen Services (`standalone/`, `service/`)

- Restricted `cobaltProxyServer.js` strictly to loopback sockets (`127.0.0.0/8`, `::1`), port 443 external targets, and random 128-bit certificate serials; wrote local CA private key with `0600` permissions.
- Restricted `standalone/service/index.js` CORS origins and `/cors-bypass/` domain allowlist (closing open SSRF), added CSRF/input checks to `/tizentube/debugger`, and pinned CDN script versions.
- Stripped CR/LF characters in `standalone/service/utils/https.js` to prevent HTTP header injection and replaced deprecated `new Buffer()` calls.

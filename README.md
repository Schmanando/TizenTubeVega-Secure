# ▶️ TizenTube (Hardened Vega OS Edition)

**TizenTubeVegaOS** is an unofficial Vega OS wrapper for [TizenTube](https://github.com/reisxd/TizenTube), enhancing your streaming viewing experience by removing ads and adding support for SponsorBlock.

## 📋 Credit

Created by [@reisxd/TizenTube](https://github.com/reisxd/TizenTube).

## 🔧 How it works

The app uses an isolated Vega OS `WebView` that loads `https://www.youtube.com/tv`. Rather than downloading remote code at runtime from a CDN, the audited `TizenTube` userscript is **bundled statically at build time** (`vega-app/src/tizenTubeScript.ts`) and injected only on verified HTTPS YouTube origins using a single-use, self-locking Trusted Types bootstrap policy.

See [SECURITY.md](./SECURITY.md) for a full overview of implemented security controls.

## 📋 Requirements

- A Vega-compatible device (e.g., Fire TV Stick 4K Select, Toshiba Fire TV)
- Nuvio TV Installer app installed on an external device from [here](https://github.com/NuvioMedia/NuvioTVSmart/releases/tag/1.8.2) or using Vega OS SDK tools.

## 📥 Installation

1. Download the `armv7` `.vpkg` file (and verify its checksum against `SHA256SUMS.txt`) from the latest [GitHub Release](https://github.com/marcosbombi/TizenTubeVega/releases).
2. Open the Nuvio TV Installer app on your external device.
3. Select "Vega OS" and "Install from file" and choose the downloaded `.vpkg` file.
4. Wait for the installation to complete.

## 🏗️ Building & Verification

### Local Userscript Rebuild & Security Tests

```bash
# Rebuild hardened userscript from local mods/ and sync to vega-app
cd mods && npm install --ignore-scripts && npm run build
node ../scripts/sync-userscript.mjs

# Run TypeScript check, ESLint, and Jest security test suite
cd ../vega-app && npm install --ignore-scripts
npx tsc --noEmit
npm run lint
npm test
```

### Building `.vpkg` via GitHub Actions

1. Fork this repository.
2. Go to **Settings** > **Actions** > **General permissions**.
3. Enable Actions for the repository.
4. Create a new tag (e.g., `v1.0.0`) or run the workflow manually to trigger `verify` -> `build` -> `release`.
5. Download the `.vpkg` artifact and `SHA256SUMS.txt` from the workflow run or release.

## ⚠️ Known Issues

On Vega 2.1, sideloaded apps may not show on the Home screen. If you can't find the app after installation, open it from **Manage Installed Applications** in the Nuvio TV Installer.

## 📄 License

GPL-3.0

---

## 🤖 Disclaimer

This project is provided as-is under GPL-3.0 and is not affiliated with, endorsed by, or connected to YouTube, Google, Amazon, or the TizenTube author.

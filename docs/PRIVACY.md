# Privacy Policy — OneTone

**Last updated:** 2026-11-22

OneTone ("一声") is a Windows desktop app that maps hardware keys to voice-input shortcuts. This policy describes what data the app handles and what leaves your computer.

## Summary

- **Voice and audio are processed locally.** OneTone does not upload microphone audio to our servers.
- **Configuration stays on your PC.** Settings are stored under `%APPDATA%\onetone\`.
- **No analytics or telemetry by default.** The app does not ship with usage tracking turned on.
- **Updates check GitHub Releases only.** The built-in updater downloads signed release artifacts from GitHub to install new versions.
- **Signing keys never ship with the app.** When a channel needs a service-side credential to sign a request, the app asks our own server to sign it instead of carrying the key in the binary.

## Data We Process Locally

| Data | Purpose | Stored where |
|------|---------|--------------|
| Key mappings & app settings | Run the app | `%APPDATA%\onetone\config\settings.json` |
| Theme, language, UI preferences | Personalization | Same config file / browser localStorage in the embedded WebView |
| Voice recognition (optional) | End-of-dictation phrases | Processed on-device via Windows SAPI and/or Vosk offline models |
| Diagnostic logs (optional export) | Troubleshooting | In-memory ring buffer; exported only when you choose to export |

## What Leaves Your Computer

1. **Software updates** — When you use "Check for updates", OneTone contacts GitHub Releases (`github.com/psterman/onetone`) to read `latest.json` and download installer files. No personal data is sent in this request beyond standard HTTPS metadata (IP address, user-agent) handled by GitHub.

2. **Optional model channels** — OneTone can forward text you type to a third-party model provider (for example Kimi, Kilo, WorkBuddy, 讯飞星火 / Loomy, 小浣熊, OpenCode Zen). Only channels you switch on yourself are contacted, and the request carries the text you asked to be processed plus whatever credentials that channel needs. Each provider applies its own privacy policy and terms, not this one.

3. **Loomy (讯飞星火) SMS sign-in** — When you sign in to the Loomy channel with your phone number, your number and the verification code you receive are sent **straight to 讯飞's own interface** (`account.xfinfr.com`). They are never sent to us. So that the channel's app-level credential does not ship inside the app binary, the app asks our own server (`my.onetone.app/loomy-sign`) to sign the request instead. The app sends only a **fingerprint of the request body** (an MD5 hash) — not your phone number and not the verification code — and the signing key exists only as a secret on our server. We do not store either value.

4. **Nothing else by default** — Beyond the above, the app does not send keystrokes, audio, or configuration to third-party analytics services.

## Third-Party Components

OneTone bundles open-source libraries (Tauri, Rust crates, Vosk, Windows SAPI). Their licenses are listed in the repository. Vosk models, if enabled, run entirely offline on your machine.

## Your Choices

- You can disable voice wake features and use key-only mapping.
- You can pause listening at any time from the app or system tray.
- You can export diagnostic logs manually (when available) to share for support — review the export before posting publicly.

## Data Removal

Uninstalling OneTone leaves your config at `%APPDATA%\onetone\`.

To completely remove all data:

1. Uninstall via **Windows Settings → Apps**
2. Delete `%APPDATA%\onetone\` manually
3. (Optional) Remove any leftover autostart entry if Windows still lists OneTone at login

## Children

OneTone is a general-purpose productivity tool and is not directed at children under 13.

## Changes

We may update this policy for new releases. The "Last updated" date at the top will change. Material changes will be noted in the release notes.

## Contact

Questions or privacy requests: open an issue at [github.com/psterman/onetone/issues](https://github.com/psterman/onetone/issues).

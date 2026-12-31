Aman 1.1.0 changes what leaves the phone and catches more phishing links.

## What changed

- **The Android app is now called Aman** (أمان in Arabic). It installs over the
  previous version.
- **Your SMS stay on the phone unless they look like a scam.** Before, the app
  sent every incoming message for analysis while it was open. Now it sends only
  a message that its own check finds suspicious, and it hides codes, balances
  and other long numbers first.
- **We no longer store the text of checked messages.**
- **More phishing links are caught:** pages that use the name of an
  international brand, and login or appeal pages on free hosting. On 202
  phishing links set aside for testing, the checker went from 4 caught to 125.
- **A suspicious SMS still warns you when the server cannot be reached.**

Please update: version 1.0.1 and earlier still send every message while open.

## Downloads

| File | What it is |
|---|---|
| `aman-<tag>.apk` | Android app |
| `aman-web-<tag>.zip` | Built web app, static files to serve behind any web server |

The APK is signed with the project's release key. It is also downloadable from
<https://aman.khudair.workers.dev/app>.

## A note on the results

Verdicts come from rules and patterns. A safe result means no known sign of
fraud was found. It does not prove that something is trustworthy.

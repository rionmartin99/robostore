# RoboStore PWAs

Installable Progressive Web Apps for **RoboStore** (customer storefront) and **RoboStore Admin** (orders & payment verification dashboard), backed by Google Apps Script + Google Sheets + Google Drive.

- **Storefront PWA:** https://rionmartin99.github.io/robostore/
- **Admin Dashboard PWA:** https://rionmartin99.github.io/robostore/admin/
- **Backend API:** Google Apps Script Web App (`v2.0.0`)

## Installing on Phone or Desktop

- **Android (Chrome):** Open either link above → tap **Install app** (or menu `⋮` → *Install app / Add to Home screen*).
- **iOS (Safari):** Open either link → Share → *Add to Home Screen*.
- **Desktop (Chrome/Edge):** Click the install icon in the address bar.

Both apps have independent manifests and service workers, so you can install **RoboStore** and **RoboStore Admin** separately on the same device.

## First-Time Admin Setup

1. Open `/admin/`.
2. Create your admin passcode (minimum 6 characters). It is stored as a salted iterated SHA-256 hash in Apps Script `ScriptProperties` — never in this repository.
3. You can also set or reset the passcode anytime directly from the linked Google Sheet via **Store Setup → Set / Change Admin PIN** or **Store Setup → Reset Admin PIN (Clear)**.

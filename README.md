# Fresh Dairy Mart – Setup Guide

One file: `index.html`. No installs needed.

## 1. Put it on GitHub (free hosting)
1. github.com → **New repository** → name `fresh-dairy-mart` → Public → Create.
2. **Add file → Upload files** → upload `index.html` → Commit.
3. **Settings → Pages → Branch: main / root → Save.**
4. After ~1 minute your site is live at `https://YOUR-USERNAME.github.io/fresh-dairy-mart/`.

## 2. Test mode (works immediately)
Without Firebase the site works, but **data stays on each person's own phone**. Customers' orders do NOT reach your dashboard. Orders still arrive on your WhatsApp (9819609168) via the "Send order on WhatsApp" button. Owner password in test mode: `admin123` (change it in the CONFIG block).

## 3. Shared online orders + prices (Firebase, free)
Needed so that prices you change appear for all customers, and customer orders appear in your dashboard.

1. console.firebase.google.com → **Add project**.
2. **Build → Realtime Database → Create database** (any region, start in locked mode).
3. **Build → Authentication → Get started → Email/Password → Enable.** Then **Users → Add user** (your email + a strong password). This is your owner login.
4. **Project settings (gear) → General → Web API Key** → copy it.
5. Realtime Database **Data** tab → copy the URL (like `https://xxxx-default-rtdb.firebaseio.com`).
6. Realtime Database → **Rules** → paste and Publish:

```json
{
  "rules": {
    "products": { ".read": true, ".write": "auth != null" },
    "settings": { ".read": true, ".write": "auth != null" },
    "orders": {
      ".read": "auth != null",
      ".write": "auth != null",
      "$id": { ".write": "auth != null || !data.exists()" }
    },
    "track": {
      "$phone": {
        ".read": true,
        "$id": { ".write": "auth != null || !data.exists()" }
      }
    }
  }
}
```

7. In `index.html`, fill in the CONFIG block:
```js
FIREBASE_DB_URL: "https://xxxx-default-rtdb.firebaseio.com",
FIREBASE_API_KEY: "your web api key",
```
8. Re-upload `index.html` to GitHub. Open the site → **Owner login** (footer) → email + password.

## Daily use
- **Products tab:** change price, bulk price, stock, add/delete items. Saves instantly.
- **Orders tab:** update order status, payment status, WhatsApp the customer, export CSV.
- **Payments tab:** see money received per eSewa / Khalti / bank / cash and who still owes.
- **Settings tab:** upload eSewa, Khalti, bank QR images, enter IDs, set delivery fee beyond 1 km, show a notice banner.

## Honest limits
- eSewa/Khalti/bank payments are **not auto-verified**. Customer pays by QR, you check your app, then tap "Mark fully paid".
- Customers can look up their order history with their phone number. Anyone who knows a number could view that number's order summary (items, total, status; not the address).
- Prices in the starting list are examples. Change them in the dashboard.
- Free delivery within 1 km is trusted by the customer's choice at checkout. You confirm the address on WhatsApp.

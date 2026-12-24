# Fresh Dairy Mart — Version 2 (review branch)

Customer address (unchanged after publishing): https://sohitsudha-hue.github.io/fresh-dairy-mart/
Owner address (after publishing): https://sohitsudha-hue.github.io/fresh-dairy-mart/admin.html

The original main branch remains unchanged until the owner explicitly approves merging the draft pull request. Nothing is deployed to Firebase by this branch.

## Activate shared prices and secure owner login

Do these steps **before merging or distributing new links**. Use the Firebase console (https://console.firebase.google.com/) signed in with your own Google account. Never share a password or private service account key.

1. Create a project, e.g. Fresh Dairy Mart, or select the project's existing empty database after checking its data. Analytics is optional.
2. Project settings → General → Your apps → add a Web app (</>). Copy the displayed public firebaseConfig fields: apiKey, authDomain, projectId, databaseURL (from Realtime Database if not shown), and appId. Do not share service-account credentials.
3. Build → Authentication → Get started → Sign-in method. Enable **Email/Password** and **Anonymous**. Anonymous allows shoppers to create their own protected order requests without registering.
4. Authentication → Users → Add user. Enter your private owner email and choose a unique strong password. Copy that user's **UID** (not email or password).
5. Authentication → Settings → Authorized domains: add `sohitsudha-hue.github.io` if required.
6. Build → Realtime Database → Create Database → Start in **locked mode**. Copy the exact HTTPS database URL. If this is an existing project with data, export a backup before doing anything; do not replace rules without reviewing existing data and app compatibility. This version uses a new customerUid field and does not migrate old phone-based tracking.
7. Realtime Database → Rules. Open the repository's `firebase-database-rules.json`. Replace **every** `REPLACE_WITH_OWNER_UID` with your exact Authentication UID, then paste the complete JSON and Publish. Test with the Rules Playground before opening the shop.
8. On the review branch, edit only `firebase-config.js`, putting that same UID in OWNER_UID and the public Firebase Web app values in FIREBASE. It is safe to share the public web configuration and UID for setup, but security depends on the database rules and your private credentials. Do not put a password in the code.
9. Merge only when satisfied with the changes and authorization. GitHub Settings → Pages should continue using main / (root). Wait until GitHub Pages finishes its deployment. The pamphlet QR remains unchanged.
10. Open the new owner address from Safari. Sign in, tap **Import original catalogue** (if the online catalogue is empty), and check each example price, quantity step, bulk discount and availability. Add your actual photos. Check Settings and upload only your intended public business payment details. Review the customer page on a second device before advertising it.

## Daily iPhone use

Owner: open /admin.html in Safari → log in → Products → tap Edit or Add product → enter name, price in NPR, unit, category, quantity step (0.5 for halves, 1 for whole items) and optional bulk pricing → choose a photo → Save product. For temporarily unavailable items, tap Sold out; tap Restock to re-enable. Deleting an item requires confirmation and does not delete orders. Customers see your saved updates on refresh.

Orders: tap Orders → Refresh → confirm receipt in WhatsApp, check item prices and delivery address, set order status and money received → Save status / payment. Payments shows recorded receipts and estimated balances, not a bank feed. Settings lets you change fees beyond 1 km, notice, and public payment QR/details. Use Safari Share → Add to Home Screen to save the dashboard shortcut.

Customer: scan the same QR, add products to cart, checkout with contact and delivery information, tap Continue to WhatsApp, then tap Send inside WhatsApp to send to +977 9819609168. WhatsApp does not send automatically. Customers selecting a quote-only item contact WhatsApp directly. My orders displays orders from that browser; clearing device/browser data removes the local history and anonymous session.

## Security and limitations

- The owner page is a public URL, but privileged reads and writes are authorized by Firebase server rules for one UID with password authentication. No test password or public phone-number lookup remains in V2. The old main version's test password should never be reused for a real account.
- Products and intended payment settings are public; orders (including contact info and addresses) are readable only by the owner and individual authenticated shopper who created a specific order. Customers can't read the entire order list or change order/payment status. Do not enable permissive rules.
- Without configured Firebase, the owner login is disabled; the customer uses the original example catalogue and WhatsApp only. No shared order saving, price edits or real payments are claimed.
- Customer totals are requests, not trusted final invoices. The client calculates discounts, delivery and amounts; the rules validate shape, types and initial status, but not a full merchandise/total recomputation. The owner should verify actual items, current prices and payment before fulfilling. For automatic verified pricing, payment or fraud prevention, add a trusted backend and rate limiting/App Check. Anonymous ordering can be spammed; monitor usage and do not treat an online request as WhatsApp confirmation.
- Payments are manual; no money moves automatically. Free delivery within 1 km is selected by the customer and confirmed by the shop. The existing Rs 50 farther-delivery price is an example, configurable in Settings.
- Customer data in old local test-mode storage stays untouched, and cannot automatically be recovered from other devices. No migration is attempted. The order ID and local summary are retained on the customer browser; no new contact/address details are saved in localStorage.
- Product/QR photos are resized in the browser and saved as public JPEG data in Realtime Database to avoid a separate storage service. Verify QR scannability and actual iPhone formats. For large catalogues, use managed object storage instead.
- Verify live Firebase rules, correct UID, anonymous auth, and WhatsApp routing on a real iPhone and a second device before opening to customers. Firebase quotas and hosting costs depend on the project and usage.

## Rule test checklist (replace placeholder first)

Test with the database rules playground or emulator:
- unauthenticated guest can read products/settings; cannot write either, cannot read/create orders;
- authenticated anonymous shopper A can create a valid new/unpaid request with their own UID, read its own exact ID, but cannot list all orders, read shopper B's order, update/delete an existing order, change the paid amount or submit an order under another UID;
- an ordinary password account with a different UID cannot edit products or see orders;
- the designated owner may add/edit/delete products, read the entire order list, update payment/status, and edit settings;
- legacy /track remains inaccessible; invalid or extra fields and malformed values are denied.

The exact rules must be deployed and tested in the actual Firebase project before launch.

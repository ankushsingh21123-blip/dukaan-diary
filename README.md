# Dukaan Diary

Offline billing and udhaar (credit) notebook for small shops.

[Try the browser demo](https://ankushsingh21123-blip.github.io/dukaan-diary/) with
sample records. For a real shop, use a dedicated origin. The demo shares its
browser storage origin with other projects on the same GitHub Pages host.

A kirana or general store owner can ring up a sale, take payment, keep a running
khata of who owes what, and see the day's numbers - on a phone, without internet,
without creating an account, and without paying for anything.

## Who it is for

Small shop owners in India who still write bills and udhaar in a paper notebook.
The people who lose money are the ones who cannot tell, at the end of the week,
who still owes them and how much stock is left.

## What it does

- **Bill**: search or type an item, tap to add, adjust quantity, see the total.
- **Paid or udhaar**: mark a bill as paid, or put it on a customer's khata.
- **Items**: a small catalogue with price, unit and stock. Stock goes down as you bill.
- **Khata**: every customer's outstanding balance, and a "Paid" button that records
  a part payment and reduces the balance.
- **Today**: sales, cash collected, udhaar given, bills, low stock, recent bills.
- **Share**: copy any bill as plain text to paste into WhatsApp.
- **Offline**: everything is stored on the device. The app opens and works with no
  network at all, and can be installed to the home screen.
- **Optional AI**: if the owner pastes their own Gemini API key in Settings, they can
  type "2 kg sugar, 1 milk, 3 Parle-G" and get bill lines. The key is stored only in
  that browser and is never part of the code or the repo. Without a key, everything
  else works exactly the same.

## Tech

Plain HTML, CSS and JavaScript. No framework, no build step, no dependencies,
no backend.

- `localStorage` holds items, customers, bills and payments as one JSON document.
- A service worker (`sw.js`) caches the app shell so it loads offline.
- A web app manifest makes it installable.
- The optional AI call goes straight from the browser to Google's Gemini API using
  the owner's own key.

## Run it

Any static file server works:

```bash
python3 -m http.server 8080
```

Then open http://localhost:8080. Service workers need `localhost` or HTTPS.

## Try a sale offline

1. Load the shop once online, then switch off the network and reopen the page.
2. In **Items**, add Tea at ₹25.50 with five units in stock. In **Khata**, add a sample customer.
3. In **Bill**, add two units of Tea, select the customer, choose **Udhaar** and save.
4. In **Khata**, tap **Paid** and enter ₹20.50. Three units should remain in stock
   and the customer should owe ₹30.50. **Today** shows ₹51 in sales and ₹20.50 collected.

If storage runs out, keep the tab open. The bill stays in the cart and the
ledger does not change. Free space without clearing site data, then retry.
If another tab has already saved changes, copy your pending edits elsewhere
before reloading. Use one tab at a time. The stale-data check cannot lock
two simultaneous writers.

## Browser regression test

The optional test needs Python, Playwright and Google Chrome. Run it from the
repository root in a Python virtual environment.

```sh
python -m pip install playwright
python tests/offline.py
```

The test serves a temporary copy on loopback and uses fresh browser contexts
at 390px and 1280px. It exercises the example above offline, simulates failed
bill and payment writes, retries both, and checks that a stale tab cannot
overwrite a newer payment. It also checks that an unreadable ledger stays
untouched and a neighbouring app's cache survives service worker activation.

## How the data fits together

```
items[]      id, name, price, unit, stock
customers[]  id, name, phone, balance
bills[]      id, ts, customerId, lines[{itemId,name,price,qty,unit}], total, paid
payments[]   id, customerId, amount, ts
```

A bill copies the price at the time of sale, so later price changes never rewrite
old bills. Stock is decremented when a bill is saved. An udhaar bill adds to the
customer's balance; a payment subtracts from it. Day totals are computed by
filtering bills and payments on the local date.

## Known limits

- Data lives in one browser on one device. There is no sync, so clearing site data
  wipes it. Export/backup is the obvious next feature.
- No GST invoice format, no barcode scanning, no multi-device login.
- The optional AI feature needs the owner's own key and an internet connection.

## Licence

MIT.

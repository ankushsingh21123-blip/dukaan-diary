# Dukaan Diary

Offline billing and udhaar (credit) notebook for small shops.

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

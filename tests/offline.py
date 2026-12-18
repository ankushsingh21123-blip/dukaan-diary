"""Exercise the static app in a fresh Chrome profile. Only synthetic records are used."""
import functools
import json
import shutil
import tempfile
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def ledger(page):
    return json.loads(page.evaluate("localStorage.getItem('dukaan-diary-v1')"))


def exercise(browser, base, width):
    context = browser.new_context(viewport={"width": width, "height": 844})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.set_default_timeout(5000)
    page.goto(base)
    page.evaluate("async () => { await caches.open('other-app-v1'); await caches.open('dukaan-diary-v1'); }")
    url = base + "dukaan-diary/"
    page.goto(url)
    page.wait_for_function("navigator.serviceWorker.controller !== null")
    context.set_offline(True)
    page.reload()
    assert not page.evaluate("caches.has('dukaan-diary-v1')")
    page.fill("#q", "Cancelled")
    page.once("dialog", lambda dialog: dialog.dismiss())
    page.click('[data-act="quick-add"]')
    expect(page.locator(".total strong")).to_have_text("₹0")
    expect(page.locator('[data-act="add-item"]')).to_have_count(0)

    page.click('[data-screen="items"]')
    page.fill("#itemName", "Tea")
    page.fill("#itemPrice", "25.50")
    page.fill("#itemStock", "5")
    page.click('[data-act="add-new-item"]')
    page.click('[data-screen="khata"]')
    page.fill("#custName", "Demo Customer")
    page.click('[data-act="add-customer"]')
    page.click('[data-screen="bill"]')
    page.click('[data-act="add-item"]')
    page.click('[aria-label="more"]')
    page.select_option("#cust", index=1)
    page.click('[data-mode="udhaar"]')
    before = ledger(page)

    # No stock or credit change until the write succeeds.
    page.evaluate("""() => {
      const write = Storage.prototype.setItem;
      window.failWrites = true;
      Storage.prototype.setItem = function (...args) {
        if (window.failWrites) throw new DOMException('Full', 'QuotaExceededError');
        return write.apply(this, args);
      };
    }""")
    page.click('[data-act="save-bill"]')
    expect(page.locator(".total strong")).to_have_text("₹51")
    expect(page.locator("#storage-error")).to_be_visible()
    expect(page.locator("#toast")).to_be_hidden()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert ledger(page) == before
    page.evaluate("window.failWrites = false")
    page.click('[data-act="save-bill"]')
    expect(page.locator("#storage-error")).to_be_hidden()
    after = ledger(page)
    assert len(after["bills"]) == 1 and not after["bills"][0]["paid"]
    assert after["items"][0]["stock"] == 3
    assert after["customers"][0]["balance"] == 51

    second = context.new_page()
    second.on("pageerror", lambda err: errors.append(str(err)))
    second.set_default_timeout(5000)
    second.goto(url)
    page.click('[data-screen="khata"]')
    page.evaluate("window.failWrites = true")
    page.once("dialog", lambda dialog: dialog.accept("20.50"))
    page.click('[data-act="pay"]')
    expect(page.locator("#storage-error")).to_be_visible()
    assert ledger(page) == after
    page.evaluate("window.failWrites = false")
    page.once("dialog", lambda dialog: dialog.accept("20.50"))
    page.click('[data-act="pay"]')
    assert ledger(page)["customers"][0]["balance"] == 30.5

    # A stale tab must not overwrite a payment recorded in the first one.
    second.click('[data-act="add-item"]')
    second.click('[data-act="save-bill"]')
    expect(second.locator("#storage-error")).to_contain_text("Reload")
    expect(second.locator(".total strong")).to_have_text("₹25.5")
    assert len(ledger(page)["payments"]) == 1 and len(ledger(page)["bills"]) == 1
    page.reload()
    page.click('[data-screen="today"]')
    expect(page.locator(".stats strong")).to_have_text(["₹51", "₹20.5", "₹51", "1"])
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert page.evaluate("caches.has('other-app-v1')")

    # A corrupt ledger must never be silently replaced by an empty one.
    invalid = json.dumps({**after, "bills": [{**after["bills"][0], "ts": "invalid"}]})
    for raw in ("{broken", invalid):
        page.evaluate("raw => localStorage.setItem('dukaan-diary-v1', raw)", raw)
        page.reload()
        expect(page.locator("#storage-error")).to_contain_text("blocked")
        page.click('[data-screen="khata"]')
        page.fill("#custName", "Blocked")
        page.click('[data-act="add-customer"]')
        assert page.evaluate("localStorage.getItem('dukaan-diary-v1')") == raw
    assert not errors, errors
    context.close()
    print(f"Passed at {width}px while offline")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        root = Path(__file__).resolve().parents[1]
        app = Path(tmp, "dukaan-diary")
        app.mkdir()
        for name in ("index.html", "styles.css", "app.js", "sw.js", "manifest.webmanifest", "icon.svg"):
            shutil.copy(root / name, app)
        handler = functools.partial(SimpleHTTPRequestHandler, directory=tmp)
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            browser = pw.chromium.launch(channel="chrome")
            try:
                for viewport in (390, 1280):
                    exercise(browser, f"http://127.0.0.1:{server.server_port}/", viewport)
            finally:
                browser.close()
                server.shutdown()

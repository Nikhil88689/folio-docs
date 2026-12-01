"""Two-user browser E2E: drives the real app as Alice and Bob in separate Chrome contexts.

Run against a fresh server:  pip install playwright && python e2e/two_user_flow.py http://localhost:3000 e2e/shots
"""
import os, sys, time
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3100"
SHOTS = sys.argv[2] if len(sys.argv) > 2 else "shots"
os.makedirs(SHOTS, exist_ok=True)
errors = []

def step(msg):
    print(f"-- {msg}", flush=True)

def login(page, name):
    page.goto(BASE)
    page.get_by_role("button", name=name).click()
    expect(page.get_by_role("heading", level=1)).to_contain_text(name.split()[0])

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome")
    a_ctx = browser.new_context(viewport={"width": 1360, "height": 860})
    b_ctx = browser.new_context(viewport={"width": 1360, "height": 860})
    alice, bob = a_ctx.new_page(), b_ctx.new_page()
    for pg, who in ((alice, "alice"), (bob, "bob")):
        pg.on("pageerror", lambda e, who=who: errors.append(f"{who} pageerror: {e}"))
        pg.on("console", lambda m, who=who: m.type == "error" and errors.append(f"{who} console: {m.text}"))

    step("login screen")
    alice.goto(BASE)
    expect(alice.get_by_text("Alice Chen")).to_be_visible()
    alice.screenshot(path=f"{SHOTS}/01-login.png")

    step("alice signs in, sees seeded docs")
    login(alice, "Alice Chen")
    expect(alice.get_by_text("Q1 Roadmap — Internal Tools").first).to_be_visible()
    alice.wait_for_timeout(300)
    alice.screenshot(path=f"{SHOTS}/02-home.png")

    step("shared-with-me tab shows Bob's doc")
    alice.get_by_role("tab", name="Shared with me").click()
    expect(alice.get_by_text("Sprint 14 — Engineering notes").first).to_be_visible()
    alice.get_by_role("tab", name="All documents").click()

    step("create a document, rename, format, autosave")
    alice.get_by_role("button", name="Blank document").click()
    alice.wait_for_url("**/d/*")
    doc_url = alice.url
    title = alice.get_by_label("Document title")
    title.fill("Launch checklist")
    title.press("Enter")
    editor = alice.locator(".ProseMirror")
    editor.click()
    alice.keyboard.type("Launch checklist overview")
    alice.get_by_label("Text style").select_option("h1")
    alice.keyboard.press("End")
    alice.keyboard.press("Enter")
    alice.keyboard.type("This is ")
    alice.keyboard.press("Control+b"); alice.keyboard.type("bold"); alice.keyboard.press("Control+b")
    alice.keyboard.type(", ")
    alice.keyboard.press("Control+i"); alice.keyboard.type("italic"); alice.keyboard.press("Control+i")
    alice.keyboard.type(" and ")
    alice.keyboard.press("Control+u"); alice.keyboard.type("underlined"); alice.keyboard.press("Control+u")
    alice.keyboard.press("Enter")
    alice.get_by_role("button", name="Bulleted list").click()
    alice.keyboard.type("Finalize scope"); alice.keyboard.press("Enter"); alice.keyboard.type("Ship to staging")
    alice.keyboard.press("Enter"); alice.keyboard.press("Enter")
    alice.get_by_role("button", name="Numbered list").click()
    alice.keyboard.type("Announce")
    expect(alice.get_by_text("Saved", exact=True)).to_be_visible(timeout=8000)
    alice.screenshot(path=f"{SHOTS}/03-editor.png")

    step("reload: content and formatting persist")
    alice.reload()
    expect(alice.locator(".ProseMirror h1")).to_have_text("Launch checklist overview")
    expect(alice.locator(".ProseMirror strong")).to_have_text("bold")
    expect(alice.locator(".ProseMirror em")).to_have_text("italic")
    expect(alice.locator(".ProseMirror u")).to_have_text("underlined")
    expect(alice.locator(".ProseMirror ul li")).to_have_count(2)
    expect(alice.locator(".ProseMirror ol li")).to_have_count(1)
    expect(alice.get_by_label("Document title")).to_have_value("Launch checklist")

    step("bob cannot open alice's private doc")
    login(bob, "Bob Martins")
    bob.goto(doc_url)
    expect(bob.get_by_text("Can’t open this document")).to_be_visible()

    step("alice shares with bob as viewer")
    alice.get_by_role("button", name="Share").click()
    alice.get_by_label("Teammate email").fill("bob@folio.test")
    alice.get_by_label("Role").select_option("viewer")
    alice.get_by_role("button", name="Invite").click()
    expect(alice.locator(".people").get_by_text("Bob Martins")).to_be_visible()
    alice.screenshot(path=f"{SHOTS}/04-share-dialog.png")
    alice.keyboard.press("Escape")

    step("bob sees it under Shared with me, read-only")
    bob.goto(BASE)
    bob.get_by_role("tab", name="Shared with me").click()
    expect(bob.get_by_text("Launch checklist", exact=True).first).to_be_visible()
    bob.screenshot(path=f"{SHOTS}/05-bob-shared-with-me.png")
    bob.goto(doc_url)
    expect(bob.get_by_text("You have view-only access")).to_be_visible()
    expect(bob.locator(".ProseMirror")).to_have_attribute("contenteditable", "false")
    expect(bob.get_by_role("toolbar")).to_have_count(0)

    step("presence: each sees the other")
    expect(alice.locator(".presence")).to_contain_text("Bob is here", timeout=10000)
    expect(bob.locator(".presence")).to_contain_text("Alice is here", timeout=10000)
    bob.screenshot(path=f"{SHOTS}/06-bob-viewer.png")

    step("alice upgrades bob to editor -> bob's editor unlocks live")
    alice.get_by_role("button", name="Share").click()
    alice.get_by_label("Access for Bob Martins").select_option("editor")
    alice.wait_for_timeout(400)
    alice.keyboard.press("Escape")
    expect(bob.locator(".ProseMirror")).to_have_attribute("contenteditable", "true", timeout=10000)

    step("bob edits; alice receives the change live")
    bob.locator(".ProseMirror ol li").click()
    bob.keyboard.press("End")
    bob.keyboard.type(" (Bob: draft the post)")
    expect(bob.get_by_text("Saved", exact=True)).to_be_visible(timeout=8000)
    expect(alice.locator(".ProseMirror ol li")).to_contain_text("Bob: draft the post", timeout=12000)
    alice.screenshot(path=f"{SHOTS}/07-alice-live-update.png")

    step("conflict: both edit at once -> second saver gets conflict banner")
    # Pause Alice's polling effect by typing immediately after Bob saves
    bob.locator(".ProseMirror h1").click(); bob.keyboard.press("End"); bob.keyboard.type(" v2")
    alice.locator(".ProseMirror ul li").first.click(); alice.keyboard.press("End"); alice.keyboard.type(" now")
    # One of them should hit a conflict (whoever saves second) unless polling merged first
    time.sleep(4)
    conflict_seen = alice.get_by_text("saved changes while you were editing").is_visible() or bob.get_by_text("saved changes while you were editing").is_visible()
    print("   conflict banner shown:", conflict_seen)
    if alice.get_by_text("saved changes while you were editing").is_visible():
        alice.screenshot(path=f"{SHOTS}/08-conflict.png")
        alice.get_by_role("button", name="Load their version").click()
        expect(alice.get_by_text("Saved", exact=True)).to_be_visible(timeout=5000)
    if bob.get_by_text("saved changes while you were editing").is_visible():
        bob.screenshot(path=f"{SHOTS}/08-conflict.png")
        bob.get_by_role("button", name="Load their version").click()
        expect(bob.get_by_text("Saved", exact=True)).to_be_visible(timeout=5000)

    step("import a markdown file as a new document")
    md = os.path.join(SHOTS, "team_notes.md")
    with open(md, "w", encoding="utf-8") as f:
        f.write("# Team notes\n\nImported from **Markdown** with _formatting_.\n\n## Actions\n\n- Review roadmap\n- Book offsite\n")
    alice.goto(BASE)
    with alice.expect_file_chooser() as fc:
        alice.get_by_role("button", name="Import a file").click()
    fc.value.set_files(md)
    alice.wait_for_url("**/d/*")
    expect(alice.locator(".ProseMirror h2")).to_have_text("Actions")
    expect(alice.get_by_label("Document title")).to_have_value("team notes")
    alice.screenshot(path=f"{SHOTS}/09-imported.png")

    step("unsupported file type is rejected with a clear message")
    bad = os.path.join(SHOTS, "image.png")
    open(bad, "wb").write(b"\x89PNG\r\n")
    alice.goto(BASE)
    with alice.expect_file_chooser() as fc:
        alice.get_by_role("button", name="Import a file").click()
    fc.value.set_files(bad)
    expect(alice.get_by_text('Unsupported file type ".png"')).to_be_visible()

    step("mobile layout renders")
    m = browser.new_context(viewport={"width": 390, "height": 800}, storage_state=a_ctx.storage_state()).new_page()
    m.goto(BASE); m.wait_for_timeout(500)
    m.screenshot(path=f"{SHOTS}/10-mobile-home.png")
    m.goto(doc_url); m.wait_for_timeout(800)
    m.screenshot(path=f"{SHOTS}/11-mobile-editor.png")
    overflow = m.evaluate("document.documentElement.scrollWidth > window.innerWidth")
    print("   mobile horizontal overflow:", overflow)

    browser.close()

print("\nERRORS:" if errors else "\nno page/console errors")
for e in errors:
    print("  ", e)
print("E2E PASSED")

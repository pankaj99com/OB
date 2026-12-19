"""Capture every Office BOX journey as HD screenshots for the walkthrough video."""
import asyncio, pathlib, re, sys
from playwright.async_api import async_playwright

BASE = "http://localhost:3100"
OUT = pathlib.Path(__file__).resolve().parent / "shots"
OUT.mkdir(exist_ok=True)
STATE = {}


async def login(pg, email):
    await pg.goto(BASE + "/"); await pg.evaluate("localStorage.clear()"); await pg.goto(BASE + "/")
    await pg.click(f'[data-demo="{email}"]'); await pg.wait_for_selector("#page .topbar", timeout=15000); await pg.wait_for_timeout(900)


async def go(pg, h, wait=".topbar"):
    await pg.evaluate(f"location.hash='{h}'"); await pg.wait_for_selector(f"#page {wait}", timeout=15000); await pg.wait_for_timeout(1200)


async def clear_toasts(pg):
    await pg.evaluate("document.getElementById('toast').innerHTML=''")


async def shot(pg, name, wait=300):
    await pg.wait_for_timeout(wait)
    # Never show a camera feed: replace the scanner viewport with a kitchen dispatch photo.
    await pg.evaluate("""() => document.querySelectorAll('.scanbox').forEach(s => {
        const v = s.querySelector('video'); if (v) { v.srcObject = null; v.style.visibility = 'hidden'; }
        s.style.background = 'url(/img/scan-dispatch.jpg) 55% 60%/cover'; })""")
    await pg.screenshot(path=str(OUT / f"{name}.png"))
    print("shot", name)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--hide-scrollbars"])
        dctx = await b.new_context(viewport={"width": 1600, "height": 900}, device_scale_factor=1.2,
                                   geolocation={"latitude": 28.4951, "longitude": 77.0890}, permissions=["geolocation"])
        mctx = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                   geolocation={"latitude": 28.4951, "longitude": 77.0890}, permissions=["geolocation"])
        d = await dctx.new_page(); m = await mctx.new_page()

        # ---- landing / sign up
        await d.goto(BASE + "/"); await d.wait_for_selector(".auth"); await shot(d, "01_login", 800)
        await d.click('[data-m="register"]'); await d.wait_for_timeout(400)
        await d.fill('[name=name]', 'Vikram Sethi'); await d.fill('[name=email]', 'vikram@example.in'); await d.fill('[name=phone]', '98111 22233')
        await d.fill('[name=password]', 'secret12')
        await d.click('#conds [data-v="Diabetes"]'); await d.click('#conds [data-v="Cholesterol"]')
        await d.fill('[name=allergies]', 'none'); await d.fill('[name=address]', 'Tower C, Cyber City, Gurugram')
        await shot(d, "02_register")

        # ---- member Rahul (subscriber)
        await login(d, "rahul@demo.in"); await shot(d, "03_member_home")
        await go(d, "#/health", ".card"); await shot(d, "04_health")
        await go(d, "#/menu", ".menu-grid"); await shot(d, "05_menu_plan")
        await d.click("text=All dishes"); await d.wait_for_timeout(600)
        await d.evaluate("window.scrollTo(0, 420)"); await shot(d, "06_menu_locked")
        await d.evaluate("window.scrollTo(0, 0)")
        await d.locator(".mi.locked [data-add]").first.click(); await d.wait_for_selector("#toast .err"); await shot(d, "07_menu_blocked_toast", 200)
        await go(d, "#/chat", ".chat .msg"); await shot(d, "08_chat")

        # ---- Arjun pay-per-meal + subscription
        await login(d, "arjun@demo.in"); await go(d, "#/menu", ".menu-grid"); await shot(d, "09_arjun_menu_prices")
        await d.locator("[data-add]").first.click(); await d.wait_for_selector("#payb"); await shot(d, "10_checkout", 500)
        await d.click('#pm [data-m="card"]'); await d.click("#payb"); await d.wait_for_selector("#toast .ok"); await clear_toasts(d)
        await go(d, "#/plan", ".plans"); await shot(d, "11_plans")
        await d.click('[data-p="dietician"]'); await d.wait_for_selector("#payb"); await shot(d, "12_sub_checkout", 500)
        await d.click("#payb"); await d.wait_for_selector(".chip-g:has-text('Active')", timeout=15000); await d.wait_for_timeout(1500)
        await clear_toasts(d); await d.evaluate("window.scrollTo(0,0)"); await shot(d, "13_subscribed")
        await d.click("[data-rc] >> nth=0"); await d.wait_for_selector("#rc"); await shot(d, "14_receipt", 400)
        await d.click(".modal .x")

        # ---- dietician Priya
        await login(d, "priya@officebox.in"); await shot(d, "15_diet_members")
        await d.click(".menu-grid a.card:has-text('Rahul')"); await d.wait_for_selector("#tab .card"); await d.wait_for_timeout(1200)
        await shot(d, "16_diet_member_health")
        h = d.url.split("#")[1]
        await go(d, "#" + h + "/menu", ".tbl"); await shot(d, "17_diet_rules")
        await login(d, "kavya@officebox.in"); await d.fill("#lk input", "OB-2471"); await d.click("#lk button")
        await d.wait_for_selector("#toast .err"); await shot(d, "18_diet_denied", 200)

        # ---- kitchen
        await login(d, "kitchen@officebox.in"); await shot(d, "19_kitchen_batches")
        btn = d.locator("[data-start]").first
        if await btn.count():
            await btn.click(); await d.wait_for_selector("#sf"); await d.fill("#sf [name=lot]", "L-8890"); await shot(d, "20_start_batch", 300)
            await d.click("#sf button"); await d.wait_for_timeout(1500); await clear_toasts(d)
            q = d.locator("[data-qa]").first
            await q.click(); await d.wait_for_selector("#qf"); await d.fill("#qf [name=core_temp]", "84"); await d.fill("#qf [name=weight_g]", "512")
            await shot(d, "21_qa", 300); await d.click("#qf button"); await d.wait_for_timeout(1500); await clear_toasts(d)
        await go(d, "#/scan", ".chips"); await d.click('[data-s="pack"]'); await d.wait_for_timeout(1000)
        await shot(d, "22_scan_list")
        await d.locator("[data-o]").first.click(); await d.wait_for_selector(".modal #mf"); await d.wait_for_timeout(800)
        await d.locator(".modal .btn-r[data-f]").click(); await d.wait_for_selector(".result.bad")
        await d.evaluate("document.querySelector('.modal .box').scrollTop = 99999"); await shot(d, "23_scan_wrong", 400)
        await d.wait_for_timeout(1700)
        await d.locator(".modal .btn-g[data-f]").click(); await d.wait_for_selector(".result.ok"); await shot(d, "24_scan_ok", 300)
        await d.wait_for_timeout(2600)
        await d.click('[data-s="dispatch"]'); await d.wait_for_timeout(1000)
        await d.locator(".card:has-text('ORD-1043') [data-o], [data-o]").first.click(); await d.wait_for_selector("#drv")
        await d.locator(".modal .btn-g[data-f]").click(); await d.wait_for_selector(".result.ok"); await shot(d, "25_dispatch", 300)
        await d.wait_for_timeout(2600)
        await go(d, "#/labels", ".labels"); await shot(d, "26_labels")

        # ---- member tracking (Rahul, already out for delivery)
        await login(d, "rahul@demo.in"); await d.click("text=Track & watch kitchen video")
        await d.wait_for_selector("text=Delivery OTP"); await d.wait_for_timeout(2500); await shot(d, "27_member_tracking")
        txt = await d.inner_text("text=Delivery OTP >> xpath=..")
        STATE["otp"] = re.findall(r"\b\d{4}\b", txt)[-1]

        # ---- mobile: member + driver
        await login(m, "rahul@demo.in"); await shot(m, "m01_member_home")
        await m.click("text=Track & watch kitchen video"); await m.wait_for_selector("text=Delivery OTP"); await m.wait_for_timeout(2500)
        await shot(m, "m02_member_otp")
        await login(m, "driver@officebox.in"); await shot(m, "m03_driver_list")
        await m.click("#duty"); await m.wait_for_timeout(1500); await shot(m, "m04_driver_onduty")
        await m.locator(".card:has-text('Rahul Kumar') [data-dl]").click(); await m.wait_for_selector("#otp"); await m.wait_for_timeout(600)
        await m.fill("#otp", STATE["otp"]); await shot(m, "m05_driver_otp")
        await m.locator(".modal .btn-g[data-f]").click(); await m.wait_for_selector(".result.ok"); await shot(m, "m06_driver_delivered", 300)
        await m.wait_for_timeout(2600)
        await login(m, "rahul@demo.in"); await go(m, "#/alerts", ".li"); await shot(m, "m07_member_alerts")
        await go(m, "#/menu", ".menu-grid"); await shot(m, "m08_member_menu")

        # ---- admin
        await login(d, "admin@officebox.in"); await shot(d, "28_admin_overview")
        await go(d, "#/pricing", "#prf"); await shot(d, "29_admin_pricing")
        await go(d, "#/payments", ".tbl"); await shot(d, "30_admin_payments")
        await go(d, "#/messages", ".tbl"); await shot(d, "31_admin_messages")
        await go(d, "#/audit", ".tbl"); await shot(d, "32_admin_audit")
        await b.close()

asyncio.run(main())

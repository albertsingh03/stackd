import os
from playwright.sync_api import sync_playwright

out = os.path.expanduser('~/shots')
os.makedirs(out, exist_ok=True)

# Palette: primary, hover, primary-foreground, light-accent text, dark tint bg, tint border, tint hover bg
THEMES = {
    'violet': dict(primary='#7c5cff', hover='#9b85ff', fg='#ffffff', light='#c9bfff', bg='#241d47', border='#4a3f86', bgh='#322a5c'),
    'orange': dict(primary='#ff7a1a', hover='#ff9b47', fg='#1e0f00', light='#ffc59b', bg='#42240e', border='#7d4a22', bgh='#573118'),
    'cyan':   dict(primary='#00d5ff', hover='#55e4ff', fg='#03222b', light='#9fecff', bg='#0c3541', border='#1f5f72', bgh='#134857'),
}

CSS = """
:root, .dark {{ --primary:{primary}!important; --primary-foreground:{fg}!important; --ring:{primary}!important; --chart-1:{primary}!important; }}
.brand-mark {{ color:{fg}!important; }}
.primary-button {{ color:{fg}!important; }} .primary-button:hover {{ background:{hover}!important; }}
.nav-tabs [data-state=active] {{ background:{bg}!important; color:{light}!important; }}
.chip-choice.on {{ background:{bg}!important; border-color:{primary}!important; color:{light}!important; }}
.tag {{ color:{primary}!important; background:{bg}!important; border-color:{border}!important; }}
.linked-chip {{ background:{bg}!important; color:{light}!important; border-color:{border}!important; }}
.linked-chip button:hover {{ background:{bgh}!important; }}
.sheet-row[aria-pressed=true] {{ background:{bg}!important; border-color:{primary}!important; }}
.set-row input:disabled {{ color:{light}!important; background:{bgh}!important; border-color:{border}!important; }}
.set-done .set-status {{ color:{primary}!important; }}
.add-set {{ background:{bg}!important; color:{light}!important; }} .add-set:hover {{ background:{bgh}!important; }}
.add-exercise {{ border-color:{border}!important; color:{light}!important; }}
.start-panel {{ border-color:{border}!important; background:linear-gradient(120deg,{bg},#151b13 74%)!important; }}
.start-panel:after {{ border-left-color:{border}!important; border-right-color:{border}!important; }}
.review-card {{ border-color:{border}!important; background:linear-gradient(120deg,{bg},#141815 70%)!important; }}
"""

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for name, t in THEMES.items():
        c = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = c.new_page()
        pg.goto('http://localhost:5173/signin-with-chatgpt?return_to=/')
        pg.wait_for_timeout(2500)
        pg.add_style_tag(content=CSS.format(**t))
        resume = pg.get_by_role('button', name='Resume session')
        if resume.count():
            resume.click()
            pg.wait_for_timeout(1000)
        pg.locator('button.machine-row').first.click()
        pg.wait_for_timeout(900)
        pg.screenshot(path=f'{out}/theme-{name}-picker.png')
        pg.keyboard.press('Escape')
        pg.wait_for_timeout(600)
        pg.get_by_role('tab', name='Machines').click()
        pg.wait_for_timeout(1200)
        pg.screenshot(path=f'{out}/theme-{name}-machines.png')
        c.close()
    b.close()
print('done')

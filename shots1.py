import os
from playwright.sync_api import sync_playwright

out = os.path.expanduser('~/shots')
os.makedirs(out, exist_ok=True)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    c = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    pg = c.new_page()
    pg.goto('http://localhost:5173/signin-with-chatgpt?return_to=/')
    pg.wait_for_timeout(2500)

    # A draft session is present: resume it so fields unlock.
    resume = pg.get_by_role('button', name='Resume session')
    if resume.count():
        resume.click()
        pg.wait_for_timeout(1200)
    pg.screenshot(path=f'{out}/p1-session.png', full_page=True)

    # Machine picker drawer.
    pg.locator('button.machine-row').first.click()
    pg.wait_for_timeout(900)
    pg.screenshot(path=f'{out}/p1-machine-picker.png')
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(600)

    # Equipment drawer.
    pg.locator('button.chip-button').first.click()
    pg.wait_for_timeout(900)
    pg.screenshot(path=f'{out}/p1-equipment.png')
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(600)

    # Machines tab.
    pg.get_by_role('tab', name='Machines').click()
    pg.wait_for_timeout(1200)
    pg.screenshot(path=f'{out}/p1-machines.png', full_page=True)

    # History: detail dialog, then edit dialog.
    pg.get_by_role('tab', name='History').click()
    pg.wait_for_timeout(1200)
    pg.screenshot(path=f'{out}/p1-history.png')
    pg.get_by_role('button', name='View session').first.click()
    pg.wait_for_timeout(900)
    pg.screenshot(path=f'{out}/p1-detail.png')
    pg.get_by_role('button', name='Edit workout').click()
    pg.wait_for_timeout(900)
    pg.screenshot(path=f'{out}/p1-edit.png', full_page=True)
    pg.get_by_role('button', name='Cancel').click()
    pg.wait_for_timeout(500)

    # Progress tab.
    pg.get_by_role('tab', name='Progress').click()
    pg.wait_for_timeout(1200)
    pg.screenshot(path=f'{out}/p1-progress.png', full_page=True)
    b.close()
print('done')

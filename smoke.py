"""Opt-in low-volume test against public services. Run manually."""
import sys
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome')
    p=b.new_page(viewport={'width':390,'height':844})
    p.set_default_timeout(25000)
    p.on('pageerror',lambda e:print(str(e)))
    p.on('console',lambda m:print(m.text[:120]) if m.type=='error' else None)
    p.goto(sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:3190/')
    for i,s in zip('ab',['Kadıköy','Taksim']):
        p.fill('#'+i,s)
        p.press('#'+i,'Enter')
        place=p.locator('#'+i+'list button').first
        place.click()
        print(p.input_value('#'+i))
    p.click('#go')
    p.wait_for_selector('#results strong')
    p.locator('#go').filter(has_text='karşılaştır').wait_for()
    print(p.inner_text('#status'),p.inner_text('#results')[:520])
    assert p.locator('a.nav').first.get_attribute('href').startswith('https://www.google.com/maps/dir/')
    assert p.locator('.leaflet-overlay-pane path').count()>=3
    for width in (320,390,1440):
        p.set_viewport_size({'width':width,'height':850})
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
    p.locator('.chart button').last.click()
    p.evaluate('window.scrollTo(0,0)')
    p.wait_for_timeout(1000)
    p.screenshot(path='preview.png')
    p.click('#swap')
    assert not p.locator('#results strong').count()
    b.close()
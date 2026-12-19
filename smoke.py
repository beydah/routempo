"""Opt-in live checks with public landmarks. Requires Playwright and Chrome."""
import sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright
out=Path(sys.argv[2] if len(sys.argv)>2 else 'screens')
out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as pw:
    b=pw.chromium.launch(channel='chrome')
    p=b.new_page(viewport={'width':390,'height':844},locale='tr-TR',has_touch=True)
    p.set_default_timeout(20000)
    errors=[]
    p.on('pageerror',lambda e:(errors.append(str(e)),print(str(e))))
    p.on('console',lambda m:print(m.text[:120]) if m.type=='error' else None)
    p.goto(sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:3190/')
    assert p.locator('#modes label').count()==4
    def sizes(stage):
        for width in (320,360,375,390,412,430,768,1024,1440):
            height={320:568,1440:900,1024:768}.get(width,844)
            p.set_viewport_size({'width':width,'height':height})
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
            if stage=='planner':
                y=p.locator('#go').bounding_box()
                print(width,round(y['height']+y['y']))
                assert y['height']+y['y']<=height
            if width in (390,1440):
                p.wait_for_timeout(500)
                p.screenshot(path=out/(stage+'-'+str(width)+'.png'))
    sizes('planner')
    p.set_viewport_size({'width':390,'height':844})
    p.click('#go')
    assert p.locator('#status').inner_text()
    for i,s in zip('ab',['Kadıköy','Taksim']):
        p.fill('#'+i,s)
        p.locator('#'+i+'list button').first.wait_for()
        p.press('#'+i,'ArrowDown')
        p.press('#'+i,'Enter')
        print(p.input_value('#'+i))
    p.click('#favorite')
    p.click('#saved')
    assert p.locator('#items button').count()>=3
    p.click('#dismiss')
    start=time.perf_counter()
    p.click('#go')
    p.wait_for_selector('#results strong')
    print('seconds',round(time.perf_counter()-start,2),p.inner_text('#results')[:320])
    assert p.locator('a.nav').first.get_attribute('href').startswith('https://www.google.com/maps/dir/')
    assert p.locator('.leaflet-overlay-pane path').count()>=3
    p.click('#lang')
    assert p.locator('#results strong').count()>0 and p.input_value('#a')
    p.click('#lang')
    sizes('results')
    p.locator('.chart button').last.click()
    p.locator('.timeline button').click()
    p.click('#closemap')
    p.click('#edit')
    p.click('#swap')
    assert not p.locator('#results strong').count()
    p.click('#pin')
    p.locator('#map').click(position={'x':410,'y':320})
    assert not p.is_visible('#closemap')
    p.context.set_offline(True)
    p.click('#go')
    print(p.inner_text('#status'))
    assert 'Çevrim' in p.inner_text('#status')
    assert not errors
    print(p.evaluate("performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd"))
    b.close()
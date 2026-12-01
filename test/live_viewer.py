"""Headless interaction checks against the site's Pages mount. Run with python test/live_viewer.py."""
import argparse
import json
import mimetypes
import shutil
import tempfile
from pathlib import Path
import re
from urllib.parse import parse_qs, urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SITE = 'https://atlas.example/lighthouse-atlas/'


def serve(route, published):
    url = route.request.url
    if url.startswith(SITE):
        path = (published / (urlparse(url).path[len('/lighthouse-atlas/'):] or 'index.html')).resolve()
        if path.is_relative_to(published) and path.is_file():
            return route.fulfill(path=path, content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
    route.abort()


def check(browser, width, published):
    recording = json.loads((ROOT / 'test/fixtures/live/desk.json').read_text())
    index = json.loads((published / 'lights/index.json').read_text())
    current = json.loads(json.dumps(index))
    activity = recording['activity']
    timeline = recording['timeline']
    urls, failures, errors = [], [], []
    online = True
    peer_module = """
      export function join(project, opts) {
        window.presenceProject = project;
        opts.onChange({enabled:true, count:2, selfKey:'self',visitors:[
          {key:'self',x:0,y:0},{key:'guest',x:-4,y:50,handle:'visitor'}]});
        return {active:true, move:p=>window.point=p, leave:()=>window.left=true};
      }
    """

    def route_request(route):
        nonlocal activity
        url = route.request.url
        if route.request.method != 'GET':
            failures.append('Unexpected request ' + route.request.method)
            return route.abort()
        if url.startswith('https://loopfunder.com/api/desk?'):
            action = parse_qs(urlparse(url).query)['action'][0]
            urls.append(action)
            if not online:
                return route.abort()
            if action not in ('activity', 'timeline'):
                failures.append(action)
                return route.abort()
            return route.fulfill(json=activity if action == 'activity' else timeline)
        if url == SITE + 'lights/index.json':
            return route.fulfill(json=current)
        if url == 'https://loopfunder.com/js/world-presence.js':
            urls.append('presence')
            return route.fulfill(body=peer_module, content_type='application/javascript')
        if url == SITE + 'test/viewer.browser.html':
            return route.fulfill(path=ROOT / 'test/viewer.browser.html', content_type='text/html')
        if not url.startswith(SITE):
            failures.append(url)
        return serve(route, published)

    def snapshot(state, kind, seq):
        item = dict(item_id='l007', title='Start Point Lighthouse', handle='~ada')
        at = '2026-12-01T21:53:15Z'
        return dict(now=at, cursor=str(seq),
                    live=[dict(item, state=state, since=at)] if state else [],
                    events=[dict(item, kind=kind, seq=seq, at=at)])

    with browser.new_context(viewport={'width': width, 'height': 860}, reduced_motion='reduce') as ctx:
        ctx.route('**/*', route_request)
        page = ctx.new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.clock.install()
        page.goto(SITE)
        expect(page.locator('#slot-list h3').first).to_be_visible()
        pins = page.locator('#map-pins button')
        card = page.locator('article')
        pin = page.locator('#map-pins [data-id=l007]')
        expected = {s['id']: s for s in index['slots']}
        # All world labels are individually hit-testable even in a coastal cluster.
        expect(pins).to_have_count(len(index['lights']) + len(expected))
        page.locator('#map').scroll_into_view_if_needed()
        assert pins.evaluate_all("""buttons => buttons.every(b=>{
          const r=b.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b
        })""")
        for site in expected.values():
            button = page.locator('#map-pins [data-id=' + site['id'] + ']')
            expect(button).to_have_accessible_name(site['name'] + ' · Open survey')
            button.focus()
            button.press('Enter')
            expect(card.get_by_role('heading', name=site['name'], exact=True)).to_be_visible()
            expect(card.locator('#survey-detail img')).to_have_js_property('naturalWidth', 264)
            expect(card.get_by_role('link', name='Claim this spot')).to_have_attribute(
                'href','https://loopfunder.com/help-build/lighthouse-atlas?claim='+site['id'])
            assert f"{site['tier']} · {site['effort']['minutes']} min" in card.inner_text()
        pin.click()
        expect(card.locator('#light-title')).to_have_text('Start Point Lighthouse')
        page.locator('#focus').click()
        expect(page.locator('#focus')).to_have_attribute('aria-pressed','true')
        page.locator('#world').click()
        page.locator('#tier-filter').select_option('showcase')
        assert page.locator('#slot-list h3').count() == sum(s['tier']=='showcase' for s in expected.values())
        assert page.evaluate('document.documentElement.scrollWidth') <= width
        assert 'presence' not in urls
        page.get_by_role('button', name='Show visitors').click()
        expect(page.locator('#people-count')).to_have_text('2 people here')
        expect(page.locator('.peer')).to_have_count(1)
        pin.focus()
        page.clock.run_for(250)
        pin.press('Enter')
        assert page.evaluate('window.point') == {'x': -3.642317, 'y': 50.2224, 'slot':'l007'}
        page.get_by_role('button', name='Hide visitors').click()
        assert page.evaluate('window.left')
        expect(page.locator('.peer')).to_have_count(0)

        for i,state in enumerate(['claimed','submitted','checked','agreeing']):
            activity=snapshot(state, 'claimed' if i==0 else 'submitted', 200+i)
            page.clock.fast_forward(15001)
            label='Claimed by ~ada' if i==0 else 'Being checked · ~ada'
            expect(pin).to_have_attribute('data-kind', 'claimed' if i==0 else 'checking')
            expect(page.locator('#activity-list')).to_contain_text(label)
            expect(card.locator('.survey-state')).to_have_text(label)
            assert not card.get_by_text('Claim this spot').count()
            assert pin.evaluate('el=>el.getAnimations().length') == 0
        for kind in ['released','rejected']:
            activity=snapshot(None,kind,210 if kind=='released' else 212)
            page.clock.fast_forward(15001)
            expect(pin).to_have_attribute('data-kind','open')
            expect(card.get_by_role('link',name='Claim this spot')).to_be_visible()
            if kind=='released':
                activity=snapshot('claimed','claimed',211)
                page.clock.fast_forward(15001)
                expect(pin).to_have_attribute('data-kind','claimed')
        activity=snapshot(None,'accepted',215)
        page.clock.fast_forward(15001)
        expect(pin).to_have_attribute('data-kind','waiting')
        expect(page.locator('#entry-list a')).to_have_count(len(index['lights']))
        site=expected['l007']
        light=dict(index['lights'][0], id=site['id'], name=site['name'], country=site['country'],
                   longitude=-3.642317,latitude=50.2224,author='~ada')
        current['lights'].append(light)
        current['slots']=[s for s in current['slots'] if s['id']!='l007']
        online=False
        page.clock.fast_forward(15001)
        expect(pin).to_have_attribute('data-kind','built')
        expect(page.locator('#activity-list')).to_contain_text('Placed by ~ada')
        expect(page.locator('#facts')).to_be_visible()
        online=True
        activity=snapshot(None,'removed',216)
        page.clock.fast_forward(30001)
        expect(pin).to_have_attribute('data-kind','open')
        current=json.loads(json.dumps(index))
        page.clock.fast_forward(15001)
        expect(page.locator('#light-count')).to_have_text(str(len(index['lights'])))
        live_ids=sorted(pins.evaluate_all('bs=>bs.map(b=>b.dataset.id+":"+b.dataset.kind)'))
        replay_rows=timeline['items']
        historical=dict(replay_rows[0],item_id='l007',accepted_at='2026-12-01T18:38:00Z',removed_at='2026-12-01T18:39:00Z')
        timeline=dict(timeline,items=[*reversed(replay_rows),historical])
        page.locator('#replay').click()
        expect(page.locator('#play')).to_have_text('Play')
        expect(pins).to_have_count(0)
        assert '?replay=1' in page.url
        scrub=page.locator('#scrub')
        def seek(n):
            scrub.fill(str(n))
            scrub.dispatch_event('input')
        expect(scrub).to_be_enabled()
        # Undated published stations may precede these two dated fixture events.
        historical_steps = []
        for step in range(1, int(scrub.get_attribute('max')) + 1):
            seek(step)
            status = scrub.get_attribute('aria-valuetext')
            if status.endswith('L007 placed'):
                expect(pin).to_have_attribute('data-kind', 'historic')
                assert '2026-12-01 UTC' in status
                historical_steps.append('placed')
            elif status.endswith('L007 removed'):
                expect(pin).to_have_count(0)
                historical_steps.append('removed')
        assert historical_steps == ['placed', 'removed']
        seek(0)
        page.locator('#speed').select_option('4')
        page.locator('#play').click()
        page.clock.run_for(100)
        page.locator('#play').click()
        before=scrub.input_value()
        page.clock.run_for(600)
        assert scrub.input_value()==before
        page.locator('#speed').select_option('16')
        page.locator('#play').click()
        page.clock.run_for(1000)
        expect(page.locator('#play')).to_have_text('Play again')
        assert sorted(pins.evaluate_all('bs=>bs.map(b=>b.dataset.id+":"+b.dataset.kind)'))==live_ids
        page.locator('#back-live').click()
        expect(page.locator('#replay')).to_be_focused()
        expect(page.locator('#happening')).to_be_visible()
        assert 'replay=' not in page.url
        page.locator('#replay').click()
        assert urls.count('timeline')==1
        page.locator('#back-live').click()
        # Stop while hidden, immediately read both sources when visible again.
        def visibility(hidden):
            page.evaluate('''hidden=>{
              Object.defineProperty(document,'hidden',{value:hidden,configurable:true});
              document.dispatchEvent(new Event('visibilitychange'));
            }''', hidden)
        visibility(True)
        requests_before=len(urls)
        page.clock.fast_forward(60001)
        assert len(urls)==requests_before
        visibility(False)
        page.wait_for_function("document.querySelector('#light-count').textContent !== '—'")
        # A visible checking outline and a real published arrival under normal motion.
        page.emulate_media(reduced_motion='no-preference')
        activity=snapshot('checked','submitted',230)
        page.clock.fast_forward(15001)
        expect(pin).to_have_attribute('data-kind','checking')
        assert pin.evaluate('el=>el.getAnimations().some(a=>a.animationName==="survey-check")')
        activity=snapshot(None,'accepted',231)
        page.clock.fast_forward(15001)
        expect(pin).to_have_attribute('data-kind','waiting')
        current['lights'].append(light)
        current['slots']=[s for s in current['slots'] if s['id']!='l007']
        page.clock.fast_forward(15001)
        expect(pin).to_have_attribute('data-kind','built')
        assert pin.evaluate('el=>el.getAnimations().length')>0
        expect(page.locator('#landing')).to_have_text('Start Point Lighthouse · Placed by ~ada')
        page.emulate_media(reduced_motion='reduce')
        page.wait_for_function("document.querySelector('#map-pins [data-id=l007]').getAnimations().length === 0")
        body=page.locator('body').inner_text()
        assert not re.search(r'[!]|\b(?:token|Sokoban|prize|money|OpenAI|Claude|Gemini|GPT)\b',body,re.I)
        current=json.loads(json.dumps(index))
        online=False
        page.goto(SITE+'?replay=1')
        expect(scrub).to_be_enabled()
        expect(page.locator('#history-note')).to_contain_text('published chart order')
        seek(int(scrub.get_attribute('max')))
        expect(page.locator('#light-count')).to_have_text(str(len(index['lights'])))
        page.locator('#back-live').click()
        page.goto(SITE+'test/viewer.browser.html')
        expect(page.locator('#result')).to_have_text('PASS', timeout=10000)
        assert not errors,errors
        assert not failures,failures


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser')
    parser.add_argument('--single-process', action='store_true')
    args = parser.parse_args()
    flags = ['--disable-background-networking']
    if args.single_process:
        flags.extend(['--single-process', '--in-process-gpu'])
    scratch = ROOT / 'scratch'
    scratch.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=scratch, prefix='atlas-pages-') as staging, sync_playwright() as pw:
        published = Path(staging) / 'lighthouse-atlas'
        published.mkdir()
        workflow = (ROOT / '.github/workflows/main.yml').read_text()
        inputs = re.search(r'cp -R (index\.html [^\n]+) _site/', workflow).group(1).split()
        extras = re.search(r'for extra in ([^;]+);', workflow).group(1).split()
        for name in inputs + extras:
            original = ROOT / name
            if original.is_dir():
                shutil.copytree(original, published / name)
            else:
                shutil.copyfile(original, published / name)
        assert not (published / 'desk').exists()
        for asset in ['src/survey-sites.json', 'lights/index.json', 'src/main.js']:
            assert (published / asset).is_file(), asset
        for width in (375, 1440):
            with pw.chromium.launch(headless=True, executable_path=args.browser, args=flags) as browser:
                check(browser, width, published)
                print(f'PASS {width}')

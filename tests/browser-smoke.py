"""Run against `pnpm dev` or use --dist for the built frontend with WebKitWebDriver.
All file operations are mocked in browser-smoke.html.
"""
import base64, json, os, subprocess, time, urllib.request
import http.server
import threading
import sys
from functools import partial
from pathlib import Path

PORT = 17515
BASE = f'http://127.0.0.1:{PORT}'
def request(path, data=None, method=None):
    payload = None if data is None else json.dumps(data).encode()
    req = urllib.request.Request(BASE+path, data=payload, method=method, headers={'Content-Type':'application/json'})
    with urllib.request.urlopen(req, timeout=30) as response:
        value = json.load(response)['value']
        if isinstance(value, dict) and 'error' in value: raise RuntimeError(value)
        return value

url = 'http://localhost:1420/tests/browser-smoke.html'
if '--dist' in sys.argv:
    # Supply the same mock IPC to the release assets without modifying dist.
    fixture = Path('tests/browser-smoke.html').read_text().split('<script>', 1)[1].split('</script>', 1)[0]
    html = Path('dist/index.html').read_text().replace('</head>', f'<script>{fixture}</script></head>').encode()

    class Assets(http.server.SimpleHTTPRequestHandler):
        def do_GET(self):
            if self.path.split('?', 1)[0] != '/':
                return super().do_GET()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
            self.send_header('Content-Length', str(len(html)))
            self.end_headers()
            self.wfile.write(html)

        def log_message(self, *args):
            pass

    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), partial(Assets, directory='dist'))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/'

env = dict(os.environ, WEBKIT_DISABLE_DMABUF_RENDERER='1')
with open('/tmp/overfiles-webdriver.log', 'w') as log:
    driver = subprocess.Popen(['WebKitWebDriver', f'--port={PORT}'], env=env, stdout=log, stderr=log)
    session = None
    try:
        for _ in range(100):
            try: request('/status'); break
            except OSError: time.sleep(.1)
        session = request('/session', {'capabilities':{'alwaysMatch':{'browserName':'MiniBrowser'}}})['sessionId']
        prefix = '/session/'+session
        def js(script): return request(prefix+'/execute/sync', {'script':script,'args':[]})
        request(prefix+'/window/rect', {'width':1280,'height':820})
        request(prefix+'/url', {'url':url})
        for _ in range(150):
            if js('return document.querySelectorAll("[data-file-item]").length > 0'): break
            time.sleep(.1)
        assert js('return document.querySelector("[data-file-item]")?.parentElement.offsetHeight > 300000'), js('return {text:document.body.innerText,errors:window.__fixtureErrors}')
        assert js('return document.querySelectorAll("canvas").length') == 0, 'Animated canvas loaded'
        count = js('return document.querySelectorAll("[data-file-item]").length')
        assert count < 100, f'Virtualization failed: {count} rendered'
        selection_ms = js('return new Promise(resolve => {const start=performance.now(); document.querySelector("[data-file-item]").click(); requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now()-start)));})')
        assert js('return document.querySelector("[aria-label=Rename]")?.disabled === false'), 'Selection failed'
        # The new toolbar preserves the tab stop and skips disabled buttons.
        assert js("""const cut = document.querySelector('[aria-label=Cut]');
            cut.focus();
            cut.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
            return document.activeElement.getAttribute('aria-label') === 'Copy'"""), 'Toolbar keys failed'
        assert js("return window.__calls.filter(c=>c.cmd==='list_directory').map(c=>c.path)") == ['/fixture']
        assert js("return !window.__calls.some(c=>c.cmd==='get_media_server_info')")
        # Verify compact dimensions and squircle corners from actual computed layout.
        control = js('const el=document.querySelector("[aria-label=Navigation]"); const s=getComputedStyle(el); return {height:el.getBoundingClientRect().height,radius:parseFloat(s.borderRadius)}')
        assert control['height'] <= 38 and 8 <= control['radius'] <= 14, control
        element = request(prefix+'/element', {'using':'css selector','value':'[aria-label="Search files"]'})
        eid = element['element-6066-11e4-a52e-4f735466cecf']
        request(prefix+f'/element/{eid}/value', {'text':'file_00001'})
        for _ in range(50):
            if js('return document.querySelectorAll("[role=option]").length > 0'): break
            time.sleep(.1)
        assert js('return document.querySelector("[role=option]").textContent.includes("file_00001")'), 'Search failed'
        js(r'document.querySelector("[aria-label=\"Clear search\"]").click()')
        # Native-backed menu wrapper must still open and invoke a dialog.
        js('Array.from(document.querySelectorAll("button")).find(el => el.textContent.trim()==="New").click()')
        for _ in range(50):
            if js('return !!document.querySelector("[role=menu]")'): break
            time.sleep(.1)
        assert js('return !!document.querySelector("[role=menu]")'), 'New menu did not open'
        js('Array.from(document.querySelectorAll("[role=menuitem]")).find(el => el.textContent.includes("Folder")).click()')
        for _ in range(50):
            if js('return !!document.querySelector("[role=dialog], dialog[open]")'): break
            time.sleep(.1)
        assert js('return !!document.querySelector("[role=dialog], dialog[open]")'), 'Create dialog did not open'
        js('Array.from(document.querySelectorAll("button")).find(el => el.textContent.trim()==="Cancel").click()')
        js('const el=document.querySelector("[data-file-item]").closest(".rf-scroll"); el.scrollTop=100000; el.dispatchEvent(new Event("scroll"));')
        for _ in range(50):
            if js('return !document.querySelector("[data-file-item]")?.textContent.includes("file_00000")'): break
            time.sleep(.1)
        assert js('return !document.querySelector("[data-file-item]").textContent.includes("file_00000")')
        assert 0 < js('return document.querySelectorAll("[data-file-item]").length') < 100
        errors = js('return window.__fixtureErrors')
        assert not errors, errors
        Path('/tmp/overfiles-ui-smoke.png').write_bytes(base64.b64decode(request(prefix+'/screenshot')))
        for mode, expected in [('home','overfiles://recent'), ('homeDirectory','/fixture'),
                               ('lastVisited','/previous'), ('custom','/custom'), ('cli','/fixture')]:
            request(prefix+'/url', {'url':url+'?startup='+mode})
            for _ in range(100):
                if js("return window.__calls.some(c=>c.cmd==='mark_startup_ready')"): break
                time.sleep(.1)
            calls = js('return window.__calls')
            assert any(c['cmd']=='mark_startup_ready' for c in calls), (mode, calls)
            reads = [c for c in calls if c['cmd']=='list_directory']
            assert [c['path'] for c in reads] == [expected], (mode, reads)
            assert reads[0]['hidden'] == (mode != 'home'), (mode, reads)
            if mode in ('home', 'lastVisited'):
                assert not any(c['cmd']=='save_settings' for c in calls), (mode, calls)
            assert not js('return window.__fixtureErrors'), mode
        print(json.dumps({'result':'PASS','virtualizedRows':count,'selectionToPaintMs':round(selection_ms,2),'navigationControl':control,'checks':['10k directory','selection','no canvas','compact controls','search','menu','create dialog','scrolling','toolbar keys','startup preferences','lazy media server'],'screenshot':'/tmp/overfiles-ui-smoke.png'}))
    finally:
        if session:
            try: request('/session/'+session, method='DELETE')
            except Exception: pass
        driver.terminate()
        driver.wait(timeout=10)

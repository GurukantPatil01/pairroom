"""Run against a disposable local instance. Requires playwright and chromium."""
from playwright.sync_api import sync_playwright
import os, shutil
base=os.getenv('BASE_URL','http://localhost:3000')
out=os.getenv('CAPTURE')
def shot(page,name):
    print(name,flush=True)
    page.evaluate("document.fonts.ready")
    if out: page.screenshot(path=f'{out}/{name}.png')
def button(page,label):
    page.get_by_role('button',name=label,exact=True).first.click()
def join(page,name):
    page.get_by_placeholder('Enter your name').fill(name)
    button(page,'Join room')
def connected(page):
    page.get_by_text('Connected',exact=True).wait_for(timeout=17000)
def media(page):
    page.wait_for_function("""() => {
      const v=document.querySelector('.stage .tile:not(.self) video')
      return v?.videoWidth>0 && v.currentTime>0 && v.srcObject.getAudioTracks().length===1
    }""",timeout=12000)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM') or (p.chromium.executable_path if os.path.exists(p.chromium.executable_path) else shutil.which('chromium')),args=['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--no-sandbox'])
    def tab():
        page=browser.new_page(viewport={'width':1280,'height':720})
        page.set_default_timeout(15000)
        # Expose statistics only in the browser test harness.
        policy = 'relay' if os.getenv('RELAY_ONLY') else 'all'
        page.add_init_script("""window.RTCPeerConnection = class extends RTCPeerConnection {
          constructor(config) {
            super({...config, iceTransportPolicy: "POLICY"})
            window.testPeer = this
          }
        }""".replace("POLICY", policy))
        page.on('pageerror',lambda e:print('error',e))
        return page
    a,b,c=tab(),tab(),tab()
    a.goto(base)
    shot(a,'home')
    button(a,'Create a room')
    a.wait_for_url('**/r/*')
    url=a.url
    a.get_by_placeholder('Enter your name').fill('Gurukant')
    shot(a,'lobby')
    for device in ['microphone','camera']:button(a,'Turn on '+device)
    a.wait_for_function("document.querySelector('video').videoWidth>0")
    shot(a,'preview')
    button(a,'Join room')
    a.get_by_text('Waiting for guest').wait_for()
    shot(a,'waiting')
    b.goto(url)
    join(b,'Anaya')
    connected(a);connected(b)
    media(b)
    shot(a,'pair')
    for device in ['microphone','camera']:button(b,'Turn on '+device)
    media(a)
    for page in [a,b]:
        page.wait_for_function("""async () => {
          const reports = [...(await window.testPeer.getStats()).values()]
          return ['audio','video'].every(k=>reports.some(r=>
            r.type==='inbound-rtp' && r.kind===k && r.bytesReceived>0))
        }""")
    a.wait_for_timeout(900)
    shot(a,'live')
    button(b,'Turn off camera')
    a.locator('.stage .tile:not(.self) .avatar').wait_for()
    shot(a,'muted')
    button(b,'Turn on camera')
    button(b,'Turn off microphone')
    a.locator('.stage .tile:not(.self) .tag svg').wait_for()
    button(b,'Turn on microphone')
    for page,message in [(a,'Hi Anaya, can you hear me?'),(b,'Yes, loud and clear!')]:
        button(page,'Chat')
        page.get_by_placeholder('Write a message').fill(message)
        button(page,'Send')
        page.get_by_text(message).wait_for()
    a.get_by_text('Yes, loud and clear!').wait_for()
    shot(a,'chat')
    c.goto(url)
    join(c,'Someone else')
    c.get_by_text('Room full.',exact=False).wait_for()
    shot(c,'full')
    b.reload()
    a.get_by_text('Waiting for guest').wait_for()
    shot(a,'drop')
    join(b,'Anaya')
    connected(a);connected(b);media(b)
    button(b,'Chat')
    b.get_by_text('Yes, loud and clear!').wait_for()
    shot(b,'recover')
    b.set_viewport_size({'width':390,'height':844})
    button(b,'Close chat')
    shot(b,'mobile')
    button(b,'Leave')
    b.get_by_text('You left the room').wait_for()
    a.on('dialog',lambda d:d.accept())
    button(a,'End for all')
    a.get_by_text('Meeting ended',exact=True).wait_for()
    shot(a,'ended')
    c.goto(url)
    c.get_by_text('This link is invalid or expired.').wait_for()
    browser.close()

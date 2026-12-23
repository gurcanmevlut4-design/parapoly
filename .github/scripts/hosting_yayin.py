#!/usr/bin/env python3
"""Hazır site klasörünü Firebase Hosting'e (ücretsiz plan) yayınlar. GitHub Actions içinde çalışır.
Kullanım: hosting_yayin.py KLASOR   Gizli anahtar: FIREBASE_SERVICE_ACCOUNT (hiçbir zaman yazdırılmaz)."""
import base64, gzip, hashlib, json, os, subprocess, sys, tempfile, time
import urllib.error, urllib.parse, urllib.request

ADAYLAR = ['parapolyoyun', 'parapoly-oyun', 'oynaparapoly']  # ilk açılabilen kullanılır, sonra hep aynısı
ESKI = 'https://gurcanmevlut4-design.github.io/parapoly/'
API = 'https://firebasehosting.googleapis.com/v1beta1/'


def bitir(m):
    print('::error::' + m)
    sys.exit(1)


def jeton(sa):
    b = lambda x: base64.urlsafe_b64encode(x).rstrip(b'=')
    n = int(time.time())
    msg = b(b'{"alg":"RS256","typ":"JWT"}') + b'.' + b(json.dumps({
        'iss': sa['client_email'], 'scope': 'https://www.googleapis.com/auth/firebase',
        'aud': 'https://oauth2.googleapis.com/token', 'iat': n, 'exp': n + 1200}).encode())
    with tempfile.NamedTemporaryFile('w', suffix='.pem') as f:  # yalnız sahibi okuyabilir (0600)
        f.write(sa['private_key'])
        f.flush()
        p = subprocess.run(['openssl', 'dgst', '-sha256', '-sign', f.name], input=msg, capture_output=True)
    if p.returncode or not p.stdout:
        bitir('Anahtar dosyasındaki özel anahtar okunamadı.')
    d = urllib.parse.urlencode({'grant_type': 'urn:ietf:params:oauth:grant-type:jwt-bearer',
                                'assertion': (msg + b'.' + b(p.stdout)).decode()}).encode()
    t = json.load(urllib.request.urlopen('https://oauth2.googleapis.com/token', d, timeout=30))['access_token']
    print('::add-mask::' + t)
    return t


def main():
    kok = sys.argv[1]
    try:
        sa = json.loads(os.environ['FIREBASE_SERVICE_ACCOUNT'])
        proje = sa['project_id']
    except Exception:
        bitir('FIREBASE_SERVICE_ACCOUNT yok ya da geçerli değil.')
    tok = jeton(sa)

    def cagir(yontem, yol, veri=None, ham=None):
        q = urllib.request.Request(yol if yol.startswith('https:') else API + yol, method=yontem,
                                   data=ham if ham is not None else None if veri is None else json.dumps(veri).encode(),
                                   headers={'Authorization': 'Bearer ' + tok, 'Content-Type':
                                            'application/octet-stream' if ham is not None else 'application/json'})
        for k in range(3):
            try:
                g = urllib.request.urlopen(q, timeout=60).read()
                return 200, json.loads(g) if g.strip() else {}
            except urllib.error.HTTPError as e:
                if e.code < 500 or k == 2:
                    try:
                        h = json.loads(e.read()).get('error', {})
                    except Exception:
                        h = {}
                    return e.code, {'durum': h.get('status', ''), 'mesaj': str(h.get('message', ''))[:300]}
            time.sleep(3)

    k, r = cagir('GET', f'projects/{proje}/sites?pageSize=50')
    if k != 200:
        bitir(f'Hosting siteleri okunamadı (HTTP {k} {r["durum"]}): {r["mesaj"]}')
    var = [s['name'].split('/')[-1] for s in r.get('sites', [])]
    site = next((a for a in ADAYLAR if a in var), None)
    if not site:
        for a in ADAYLAR:
            k, r = cagir('POST', f'projects/{proje}/sites?siteId={a}', {})
            print(a, 'HTTP', k, '' if k == 200 else r['durum'] + ': ' + r['mesaj'])
            if k == 200:
                site = a
                break
            if k in (401, 403):
                bitir('Hizmet hesabının Hosting yetkisi yok. Gereken rol: Firebase Hosting Yöneticisi.')
        else:
            bitir('Aday adların hiçbiri açılamadı.')
    adres = f'https://{site}.web.app/'

    dosya, icerik = {}, {}
    for d, _, fs in os.walk(kok):
        for f in fs:
            y = os.path.join(d, f)
            b = open(y, 'rb').read()
            u = '/' + os.path.relpath(y, kok).replace(os.sep, '/')
            if u == '/firebase-config.js':  # davet ve paylaşım bağlantıları bu kopyada yeni adresi göstersin
                b = b.replace(ESKI.encode(), adres.encode())
            z = gzip.compress(b, 9, mtime=0)
            h = hashlib.sha256(z).hexdigest()
            dosya[u], icerik[h] = h, z
    if '/index.html' not in dosya or '/gizlilik.html' not in dosya:
        bitir('Site klasörü eksik, yayınlanmadı.')
    onb = lambda g, s: {'glob': g, 'headers': {'Cache-Control': f'max-age={s}'}}
    k, v = cagir('POST', f'sites/{site}/versions', {'config': {'headers': [onb('**', 600), onb('/tanitim/img/**', 86400)]}})
    if k != 200:
        bitir(f'Sürüm açılamadı (HTTP {k} {v["durum"]}): {v["mesaj"]}')
    k, p = cagir('POST', v['name'] + ':populateFiles', {'files': dosya})
    if k != 200:
        bitir(f'Dosya listesi kabul edilmedi (HTTP {k} {p["durum"]}): {p["mesaj"]}')
    for h in p.get('uploadRequiredHashes', []):
        k, r = cagir('POST', p['uploadUrl'] + '/' + h, ham=icerik[h])
        if k != 200:
            bitir(f'Dosya yüklenemedi (HTTP {k}).')
    k, r = cagir('PATCH', v['name'] + '?update_mask=status', {'status': 'FINALIZED'})
    if k == 200:
        k, r = cagir('POST', f'sites/{site}/releases?versionName={v["name"]}', {})
    if k != 200:
        bitir(f'Yayınlanamadı (HTTP {k} {r["durum"]}): {r["mesaj"]}')
    print(f'Yayında: {adres} ({len(dosya)} dosya)')


main()

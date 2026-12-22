#!/usr/bin/env python3
"""Parapoly: oyundaki yeni şikayetleri (/reports) Parapoly Gmail adresine e-posta olarak gönderir.

GitHub Actions'ta zamanlanmış olarak çalışır (.github/workflows/sikayet.yml).
Gizli anahtarlar: FIREBASE_SERVICE_ACCOUNT (zaten var), GMAIL_APP_PASSWORD (Gmail uygulama şifresi).
Gönderilen şikayetler /mailed/reports/<kimlik> altına işaretlenir. Bu yol kurallarda tanımlı
olmadığı için oyuncular okuyamaz ve yazamaz; yalnızca hizmet hesabı erişir.
"""
import base64, datetime, json, os, re, smtplib, ssl, subprocess, sys, tempfile, time
import urllib.error, urllib.parse, urllib.request
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

MAX_PER_RUN = int(os.environ.get('MAX_PER_RUN') or 25)   # tek çalışmada en çok kaç ayrı e-posta
BACKLOG_MAX = 40                                         # ilk çalışmadaki özet e-postasına giren eski şikayet sayısı
WHY = {'kufur': 'Küfür / hakaret', 'taciz': 'Taciz / tehdit', 'uygunsuz': 'Uygunsuz içerik',
       'ses': 'Sesli sohbette rahatsızlık', 'hile': 'Hile / oyunu bozma', 'diger': 'Diğer'}
TZ = datetime.timezone(datetime.timedelta(hours=3))      # Türkiye saati

def out(m): print(m, flush=True)
def summary(m):
    s = os.environ.get('GITHUB_STEP_SUMMARY')
    if s:
        with open(s, 'a', encoding='utf8') as f: f.write(m + '\n')
def fail(m):
    out('::error::' + m); summary('❌ ' + m); sys.exit(1)

def one_line(v, n):
    """Konu satırı için: kontrol karakterlerini ve satır sonlarını at, kısalt."""
    s = re.sub(r'[\x00-\x1f\x7f\u2028\u2029]+', ' ', str(v if v is not None else '')).strip()
    return s[:n] or '?'
def body_text(v, n):
    s = str(v if v is not None else '').replace('\r\n', '\n').replace('\r', '\n')
    s = re.sub(r'[\x00-\x08\x0b-\x1f\x7f]', '', s)
    return s[:n]
def when(t):
    try: return datetime.datetime.fromtimestamp(float(t) / 1000, TZ).strftime('%d.%m.%Y %H:%M')
    except Exception: return '?'

# ---------- Firebase erişimi ----------
def access_token():
    if os.environ.get('FIREBASE_ACCESS_TOKEN'):          # yalnızca deneme için
        return os.environ['FIREBASE_ACCESS_TOKEN']
    raw = os.environ.get('FIREBASE_SERVICE_ACCOUNT') or ''
    if not raw.strip(): fail('FIREBASE_SERVICE_ACCOUNT gizli anahtarı tanımlı değil.')
    try: sa = json.loads(raw)
    except Exception: fail('FIREBASE_SERVICE_ACCOUNT bir hizmet hesabı JSON dosyası değil.')
    for k in ('client_email', 'private_key'):
        if not isinstance(sa.get(k), str) or not sa.get(k): fail('Anahtar dosyasında "' + k + '" yok.')
    b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b'=')
    now = int(time.time())
    token_url = os.environ.get('TOKEN_URL') or 'https://oauth2.googleapis.com/token'
    msg = b64(json.dumps({'alg': 'RS256', 'typ': 'JWT'}).encode()) + b'.' + b64(json.dumps({
        'iss': sa['client_email'], 'aud': 'https://oauth2.googleapis.com/token', 'iat': now, 'exp': now + 600,
        'scope': 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email'}).encode())
    with tempfile.TemporaryDirectory() as d:
        os.chmod(d, 0o700); kp = os.path.join(d, 'k.pem')
        with open(os.open(kp, os.O_WRONLY | os.O_CREAT, 0o600), 'w') as f: f.write(sa['private_key'])
        p = subprocess.run(['openssl', 'dgst', '-sha256', '-sign', kp], input=msg, capture_output=True)
    if p.returncode != 0 or not p.stdout: fail('Anahtar dosyasındaki özel anahtar okunamadı.')
    jwt = (msg + b'.' + b64(p.stdout)).decode()
    try:
        r = urllib.request.urlopen(urllib.request.Request(token_url, data=urllib.parse.urlencode(
            {'grant_type': 'urn:ietf:params:oauth:grant-type:jwt-bearer', 'assertion': jwt}).encode()), timeout=30)
        tok = json.load(r)['access_token']
    except urllib.error.HTTPError as e:
        fail('Google anahtarı kabul etmedi (HTTP ' + str(e.code) + '). FIREBASE_SERVICE_ACCOUNT anahtarını yenileyin.')
    except Exception as e:
        fail('Google ile bağlantı kurulamadı (' + type(e).__name__ + ').')
    if os.environ.get('GITHUB_ACTIONS'): out('::add-mask::' + tok)
    return tok

class DB:
    def __init__(self, url, tok): self.url, self.tok = url.rstrip('/'), tok
    def _req(self, path, method='GET', data=None, q=None):
        u = self.url + '/' + path.strip('/') + '.json'
        if q: u += '?' + urllib.parse.urlencode(q)
        body = None if data is None else json.dumps(data).encode()
        req = urllib.request.Request(u, data=body, method=method, headers={
            'Authorization': 'Bearer ' + self.tok, 'Content-Type': 'application/json'})
        for i in range(3):
            try: return json.load(urllib.request.urlopen(req, timeout=30))
            except urllib.error.HTTPError as e:
                if e.code in (401, 403): fail('Hizmet hesabının veritabanını okuma yetkisi yok (HTTP ' + str(e.code) + ').')
                if i == 2: fail('Firebase hata verdi (HTTP ' + str(e.code) + ').')
            except Exception as e:
                if i == 2: fail('Firebase ile bağlantı kurulamadı (' + type(e).__name__ + ').')
            time.sleep(2 * (i + 1))
    def keys(self, path):
        v = self._req(path, q={'shallow': 'true'})
        return set(v.keys()) if isinstance(v, dict) else set()
    def get(self, path): return self._req(path)
    def patch(self, path, data): return self._req(path, 'PATCH', data)

def safe_key(k):  # push kimlikleri: harf, rakam, - ve _
    return isinstance(k, str) and re.fullmatch(r'[A-Za-z0-9_-]{1,64}', k) is not None

# ---------- e-posta ----------
class Mailer:
    def __init__(self, user, pw):
        self.user, self.pw, self.s = user, pw, None
    def __enter__(self):
        host = os.environ.get('SMTP_HOST') or 'smtp.gmail.com'
        port = int(os.environ.get('SMTP_PORT') or 465)
        try:
            if os.environ.get('SMTP_PLAIN'):                 # yalnızca deneme için
                self.s = smtplib.SMTP(host, port, timeout=30)
            else:
                self.s = smtplib.SMTP_SSL(host, port, timeout=30, context=ssl.create_default_context())
            self.s.login(self.user, self.pw)
        except smtplib.SMTPAuthenticationError:
            fail('Gmail girişi reddedildi. GMAIL_APP_PASSWORD bir uygulama şifresi olmalı (normal şifre çalışmaz).')
        except Exception as e:
            fail('Gmail ile bağlantı kurulamadı (' + type(e).__name__ + ').')
        return self
    def send(self, subject, text):
        m = EmailMessage()
        m['From'] = 'Parapoly Şikayet <' + self.user + '>'
        m['To'] = self.user
        m['Subject'] = subject
        m['Date'] = formatdate(localtime=False)
        m['Message-ID'] = make_msgid(domain='parapoly.app')
        m.set_content(text, charset='utf-8')
        self.s.send_message(m)
    def __exit__(self, *a):
        try: self.s.quit()
        except Exception: pass

def report_text(k, r):
    why = WHY.get(r.get('why'), one_line(r.get('why') or 'belirtilmemiş', 40))
    msgs = body_text(r.get('txt'), 2000).strip()
    return '\n'.join([
        'Oyunda yeni bir şikayet var.', '',
        'Şikayet edilen: ' + one_line(r.get('nm'), 20) + '  (kimlik: ' + one_line(r.get('about'), 64) + ')',
        'Şikayet eden:   ' + one_line(r.get('from'), 20) + '  (kimlik: ' + one_line(r.get('by'), 64) + ')',
        'Neden:          ' + why,
        'Zaman:          ' + when(r.get('t')) + ' (Türkiye saati)',
        'Şikayet no:     ' + k, '',
        'Şikayet edilenin son sohbet mesajları:',
        ('\n'.join('  > ' + l for l in msgs.split('\n')) if msgs else '  (sohbette mesajı yok)'), '',
        'Uzaklaştırmak için: Firebase panelinde Realtime Database > ban altına bu kimliği true değeriyle ekle:',
        '  ' + one_line(r.get('about'), 64),
        '', '— Parapoly şikayet takibi (otomatik e-posta)'])

def report_subject(r):
    why = WHY.get(r.get('why'), one_line(r.get('why') or 'neden yok', 40))
    return 'Parapoly şikayet: ' + one_line(r.get('nm'), 20) + ' · ' + why + ' · ' + one_line(r.get('from'), 20) + ' bildirdi'

def main():
    db_url = os.environ.get('DB_URL') or ''
    mail_user = os.environ.get('MAIL_USER') or ''
    pw = (os.environ.get('GMAIL_APP_PASSWORD') or '').replace(' ', '')
    if not db_url.startswith(('https://', 'http://127.0.0.1')): fail('DB_URL eksik.')
    if '@' not in mail_user: fail('MAIL_USER eksik.')
    if not pw:
        out('::warning::GMAIL_APP_PASSWORD gizli anahtarı tanımlı değil, şikayetler e-postayla gönderilmedi.')
        summary('⚠️ Şikayet e-postası kapalı: GMAIL_APP_PASSWORD gizli anahtarı tanımlı değil.'); return
    db = DB(db_url, access_token())
    all_keys = {k for k in db.keys('reports') if safe_key(k)}
    mailed = {k for k in db.keys('mailed/reports') if safe_key(k)}
    first = not db.get('mailed/init')
    new = sorted(all_keys - mailed)   # push kimlikleri zamana göre sıralanır
    gone = sorted(mailed - all_keys)  # panelden silinmiş şikayetlerin işaretleri temizlenir
    sent = 0
    if not first and not new:
        if gone: db.patch('mailed/reports', {k: None for k in gone})
        out('Yeni şikayet yok.'); summary('✅ Yeni şikayet yok.'); return
    with Mailer(mail_user, pw) as ml:  # yalnızca gönderilecek bir şey varsa Gmail'e bağlanır
        if first:
            items = []
            for k in new[-BACKLOG_MAX:]:
                r = db.get('reports/' + k)
                if isinstance(r, dict): items.append((k, r))
            lines = ['Şikayet takibi açıldı. Bundan sonra her yeni şikayet ayrı bir e-posta olarak gelecek.', '',
                     ('Daha önce gelmiş ' + str(len(new)) + ' şikayet var' +
                      (', en yeni ' + str(len(items)) + ' tanesi aşağıda:' if len(new) > len(items) else ':')) if new
                     else 'Daha önce gelmiş şikayet yok.', '']
            for k, r in reversed(items):
                lines += ['• ' + when(r.get('t')) + ' — ' + one_line(r.get('nm'), 20) + ' (' + one_line(r.get('about'), 64) + '), ' +
                          WHY.get(r.get('why'), one_line(r.get('why') or 'neden yok', 40)) + ', bildiren ' + one_line(r.get('from'), 20)]
                msgs = body_text(r.get('txt'), 600).strip()
                if msgs: lines += ['    > ' + l for l in msgs.split('\n')[-5:]]
            lines += ['', '— Parapoly şikayet takibi (otomatik e-posta)']
            ml.send('Parapoly şikayet: önceki şikayetler özeti (' + str(len(new)) + ')', '\n'.join(lines))
            upd = {'init': {'.sv': 'timestamp'}}
            upd.update({'reports/' + k: {'.sv': 'timestamp'} for k in new})
            db.patch('mailed', upd)
            sent = 1
        else:
            for k in new[:MAX_PER_RUN]:
                r = db.get('reports/' + k)
                if isinstance(r, dict):
                    ml.send(report_subject(r), report_text(k, r)); sent += 1
                db.patch('mailed/reports', {k: {'.sv': 'timestamp'}})
    if gone: db.patch('mailed/reports', {k: None for k in gone})
    left = 0 if first else max(0, len(new) - MAX_PER_RUN)
    m = ('İlk çalışma: ' + str(len(new)) + ' eski şikayet özet olarak gönderildi.') if first else \
        (str(sent) + ' yeni şikayet e-postayla gönderildi.' + (' ' + str(left) + ' tanesi sonraki çalışmada.' if left else ''))
    out(m); summary('✅ ' + m)

if __name__ == '__main__':
    main()

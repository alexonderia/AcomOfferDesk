"""Local-only viewer/composer backed by real GreenMail SMTP/IMAP, never a relay."""
import email.policy
from email import message_from_bytes
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import imaplib
import json
import os
import smtplib
import ssl
from urllib.parse import parse_qs, urlparse

PASSWORD = os.environ['MAIL_LAB_PASSWORD']
USERS = {'desk', 'supplier', 'responsible'}


def mailbox(user):
    conn = imaplib.IMAP4_SSL('mail-test', 3993, ssl_context=ssl.create_default_context())
    conn.login(user, PASSWORD)
    conn.select('INBOX', readonly=True)
    return conn


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, body, content_type='application/json; charset=utf-8', status=200):
        raw = body.encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == '/':
            return self.reply(PAGE, 'text/html; charset=utf-8')
        params = parse_qs(url.query)
        user = params.get('user', ['supplier'])[0]
        if user not in USERS:
            return self.reply('{}', status=400)
        try:
            with mailbox(user) as conn:
                if url.path == '/messages':
                    _, data = conn.uid('search', None, 'ALL')
                    messages = []
                    for uid in reversed((data[0] or b'').split()):
                        _, parts = conn.uid('fetch', uid, '(BODY.PEEK[HEADER])')
                        raw = next(p[1] for p in parts if isinstance(p, tuple))
                        msg = message_from_bytes(raw, policy=email.policy.default)
                        messages.append(dict(uid=uid.decode(), subject=str(msg.get('Subject', 'Без темы')),
                            sender=str(msg.get('From', '')), to=str(msg.get('To', '')), date=str(msg.get('Date', ''))))
                    return self.reply(json.dumps(messages, ensure_ascii=False))
                if url.path == '/message':
                    uid = params.get('uid', [''])[0]
                    if not uid.isdigit():
                        return self.reply('{}', status=400)
                    _, parts = conn.uid('fetch', uid, '(BODY.PEEK[])')
                    msg = message_from_bytes(next(p[1] for p in parts if isinstance(p, tuple)), policy=email.policy.default)
                    plain = msg.get_body(preferencelist=('plain',))
                    rich = msg.get_body(preferencelist=('html',))
                    return self.reply(json.dumps(dict(subject=str(msg.get('Subject', '')), sender=str(msg.get('From', '')),
                        message_id=str(msg.get('Message-ID', '')), references=str(msg.get('References', '')),
                        to=str(msg.get('To', '')), text=plain.get_content() if plain else '',
                        html=rich.get_content() if rich else '',
                        files=[part.get_filename() for part in msg.iter_attachments()]), ensure_ascii=False))
        except Exception:
            return self.reply(json.dumps({'error': 'Почтовый сервер пока недоступен'}), status=503)
        self.reply('{}', status=404)

    def do_POST(self):
        # Browser actions are local only; reject cross-origin forms/requests.
        if self.path != '/send' or self.headers.get('Content-Type') != 'application/json':
            return self.reply('{}', status=400)
        if self.headers.get('Origin') not in {None, 'http://127.0.0.1:8025', 'http://localhost:8025'}:
            return self.reply('{}', status=403)
        try:
            size = int(self.headers.get('Content-Length', 0))
            if size <= 0 or size > 100_000:
                return self.reply('{}', status=400)
            data = json.loads(self.rfile.read(size))
            sender = data.get('sender', 'supplier@lab.test')
            if sender not in {'supplier@lab.test', 'unknown@lab.test'}:
                return self.reply('{}', status=400)
            msg = EmailMessage()
            msg['From'], msg['To'] = sender, 'desk@lab.test'
            msg['Subject'] = data.get('subject', 'Ответ на заявку')
            msg['Date'], msg['Message-ID'] = formatdate(localtime=False), make_msgid(domain='lab.test')
            if data.get('in_reply_to'):
                msg['In-Reply-To'] = data['in_reply_to']
                msg['References'] = data['in_reply_to']
            msg.set_content(data.get('text', 'Тестовый ответ'))
            if data.get('attachment'):
                msg.add_attachment('Тестовое коммерческое предложение. Стоимость: 125000 рублей.'.encode('utf-8'),
                    maintype='text', subtype='plain', filename='Коммерческое предложение.txt')
            with smtplib.SMTP_SSL('mail-test', 3465, context=ssl.create_default_context()) as smtp:
                smtp.login('desk', PASSWORD)
                smtp.send_message(msg)
            self.reply(json.dumps({'ok': True}))
        except Exception:
            self.reply(json.dumps({'error': 'Не удалось отправить тестовое письмо'}), status=503)


PAGE = r'''<!doctype html><html lang="ru"><meta charset="utf-8"><title>Почтовый стенд Acom</title>
<style>body{font:16px Arial;background:#f3f5f8;color:#182338;margin:24px}main{max-width:1100px;margin:auto}section{background:white;border-radius:12px;padding:24px;margin:16px 0}button,select,input,textarea{font:inherit;padding:10px;margin:5px;border:1px solid #cbd2df;border-radius:6px}button{cursor:pointer;color:#1757be}textarea{width:95%;height:160px}input{width:85%}iframe{width:100%;height:590px;border:0}pre{white-space:pre-wrap;overflow-wrap:anywhere}.mail{display:block;text-align:left;width:100%}.muted{color:#64748b}h1{margin-bottom:8px}</style>
<main><h1>Почтовый стенд Acom</h1><div class="muted">Локальные SMTP/IMAP. Письма хранятся внутри стенда и не доставляются в интернет.</div>
<section><label>Ящик <select id="user"><option value="supplier">supplier@lab.test — поставщик</option><option value="desk">desk@lab.test — система</option><option value="responsible">responsible@lab.test — ответственный</option></select></label><button onclick="load()">Обновить письма</button><div id="list"></div></section>
<section id="detail" hidden><h2 id="subject"></h2><p id="meta"></p><p id="files"></p><iframe id="html" sandbox="" referrerpolicy="no-referrer"></iframe><pre id="plain"></pre><button onclick="reply()">Ответить на это письмо</button></section>
<section><h2>Отправить ответ в систему</h2><label>Отправитель <select id="sender"><option>supplier@lab.test</option><option>unknown@lab.test</option></select></label><br><input id="topic" aria-label="Тема" placeholder="Тема письма"><textarea id="text" aria-label="Текст" placeholder="Текст ответа и код заявки из исходного письма"></textarea><label><input style="width:auto" type="checkbox" id="attachment">Приложить тестовый файл КП</label><br><button onclick="send()">Отправить в desk@lab.test</button><span id="status"></span></section></main>
<script>let current,replyId='';const $=id=>document.getElementById(id);async function load(){const r=await fetch('/messages?user='+$('user').value);const data=await r.json();$('list').replaceChildren();if(!r.ok){$('list').textContent=data.error;return}if(!data.length)$('list').textContent='Писем пока нет';for(const m of data){const b=document.createElement('button');b.className='mail';b.textContent=m.subject+' · '+m.sender;b.onclick=()=>openMail(m.uid);$('list').append(b)}}
async function openMail(uid){current=await(await fetch('/message?user='+$('user').value+'&uid='+uid)).json();$('detail').hidden=false;$('subject').textContent=current.subject;$('meta').textContent='От: '+current.sender+' → Кому: '+current.to;$('files').textContent=current.files.length?'Вложения: '+current.files.join(', '):'';$('html').hidden=!current.html;$('plain').hidden=!!current.html;$('html').srcdoc='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">'+current.html;$('plain').textContent=current.text;}
function reply(){replyId=current.message_id;$('topic').value='Re: '+current.subject;$('text').value='Здравствуйте! Направляем коммерческое предложение.\nСтоимость: 125000 рублей. Срок поставки: 10 дней.';$('text').focus()}
async function send(){$('status').textContent='Отправляем…';const r=await fetch('/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sender:$('sender').value,subject:$('topic').value,text:$('text').value,attachment:$('attachment').checked,in_reply_to:replyId})});$('status').textContent=r.ok?'Письмо принято SMTP-сервером':'Ошибка отправки';if(r.ok){replyId='';load()}}
$('user').onchange=load;load();</script></html>'''

if __name__ == '__main__':
    ThreadingHTTPServer(('0.0.0.0', 8025), Handler).serve_forever()

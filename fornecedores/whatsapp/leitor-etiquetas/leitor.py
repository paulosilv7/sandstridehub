"""Fica entre o WAHA e o Supabase, no mesmo PC. SOMENTE LEITURA: nada é enviado ao WhatsApp.
Repassa cada aviso do WAHA ao wa-receber sem alterar e, quando chega um PDF em grupo, lê as etiquetas
e manda os pedidos para o fabrica-receber. O PDF é apagado depois de lido."""
import hashlib, hmac, json, os, queue, re, threading, time, urllib.error, urllib.parse, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from etiquetas import ler

BASE = os.environ['SUPABASE_FUNCOES']
SEGREDO = os.environ['WAHA_HMAC_KEY'].encode()
CHAVE_WAHA = os.environ['WAHA_API_KEY']
DIR = os.environ.get('DADOS', '/dados')
os.makedirs(DIR, exist_ok=True)
fila = queue.Queue()


def assinar(corpo):
    return hmac.new(SEGREDO, corpo, hashlib.sha512).hexdigest()


def postar(funcao, corpo, assinatura):
    req = urllib.request.Request(f'{BASE}/{funcao}', data=corpo, method='POST',
                                 headers={'Content-Type': 'application/json', 'X-Webhook-Hmac': assinatura})
    try:
        with urllib.request.urlopen(req, timeout=150) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def guardar_pdf(evento):
    """Baixa na hora (o WAHA apaga o arquivo em poucos minutos) e põe na fila em disco."""
    p = evento.get('payload') or {}
    m = p.get('media') or {}
    grupo = str(p.get('from') or '')
    if evento.get('event') != 'message' or not grupo.endswith('@g.us') or m.get('mimetype') != 'application/pdf':
        return
    if not m.get('url'):
        raise RuntimeError('WAHA não baixou o PDF: ' + str(m.get('error')))
    caminho = urllib.parse.urlsplit(m['url']).path
    req = urllib.request.Request('http://waha:3000' + caminho, headers={'X-Api-Key': CHAVE_WAHA})
    with urllib.request.urlopen(req, timeout=120) as r:
        pdf = r.read()
    ident = hashlib.sha256(str(p.get('id')).encode()).hexdigest()[:24]
    nome = re.sub(r'\.pdf$', '', str(m.get('filename') or ident), flags=re.I)
    open(f'{DIR}/{ident}.pdf', 'wb').write(pdf)
    json.dump({'grupo': grupo, 'lote': nome, 'ts': p.get('timestamp') or int(time.time())},
              open(f'{DIR}/{ident}.json', 'w'))
    fila.put(ident)


def processar(ident):
    job = json.load(open(f'{DIR}/{ident}.json'))
    pdf = f'{DIR}/{ident}.pdf'
    if os.path.exists(pdf):
        job['itens'], job['falhas'] = ler(pdf)
        json.dump(job, open(f'{DIR}/{ident}.json', 'w'))
        os.remove(pdf)
    if job.get('itens'):
        corpo = json.dumps(job).encode()
        status, resposta = postar('fabrica-receber', corpo, assinar(corpo))
        if status != 200:
            raise RuntimeError(f'fabrica-receber respondeu {status}')
        print(job['lote'], len(job['itens']), 'etiquetas,', len(job['falhas']), 'sem leitura:',
              resposta.decode()[:300], flush=True)
    os.remove(f'{DIR}/{ident}.json')


def trabalhador():
    while True:
        ident = fila.get()
        try:
            processar(ident)
        except Exception as e:  # tenta de novo em 5 minutos
            print('falha ao ler', ident, e, flush=True)
            threading.Timer(300, fila.put, [ident]).start()


class Receptor(BaseHTTPRequestHandler):
    def do_POST(self):
        corpo = self.rfile.read(int(self.headers.get('Content-Length', 0)))
        assinatura = (self.headers.get('X-Webhook-Hmac') or '').strip().lower()
        if not hmac.compare_digest(assinatura, assinar(corpo)):
            self.send_response(401); self.end_headers(); return
        try:
            guardar_pdf(json.loads(corpo))
        except Exception as e:
            print('falha ao guardar PDF:', e, flush=True)
        try:
            status, resposta = postar('wa-receber', corpo, assinatura)
        except Exception as e:
            status, resposta = 502, str(e).encode()
        self.send_response(status); self.end_headers(); self.wfile.write(resposta)

    def log_message(self, *a):
        pass


if __name__ == '__main__':
    for f in os.listdir(DIR):
        if f.endswith('.json'):
            fila.put(f[:-5])
    threading.Thread(target=trabalhador, daemon=True).start()
    ThreadingHTTPServer(('0.0.0.0', 8080), Receptor).serve_forever()

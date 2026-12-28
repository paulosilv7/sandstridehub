"""Lê o PDF de etiquetas enviado à Pechincha Livre. Mesma leitura usada na carga de dezembro."""
import glob, re, subprocess, tempfile
import zxingcpp
from PIL import Image

SKU = re.compile(r'^\s*\d+\.\s+(.+?)\s{2,}\*(\d+)\s*$', re.M)


def _nome_ml(p):
    L = p.split('\n')
    i = next((k for k, l in enumerate(L) if 'Endereço:' in l or 'Endereco:' in l), None)
    if i is None:
        return ''
    acc = []
    for k in range(i - 1, max(i - 5, -1), -1):
        l = L[k].strip()
        if not l:
            if acc:
                break
            continue
        if re.search(r'NF:|>|Despachar|XSP|SPA|XMG|^\d+$|CEP:', l):
            break
        acc.insert(0, l)
    n = re.sub(r'\s*\([^)]*\)\s*', ' ', ' '.join(acc)).strip()
    return re.sub(r'\s+', ' ', n)


def _nome_dest(p):
    L = [l.strip() for l in p.split('\n')]
    for k, l in enumerate(L):
        if l.startswith('DESTINAT'):
            for m in L[k + 1:k + 4]:
                if m:
                    return re.sub(r'\s+', ' ', m)
    return ''


def _envio_pelo_codigo(pdf, pg):
    """Etiquetas "Retira na..." não têm o nº do envio no texto: lê o código de barras/QR."""
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(['pdftoppm', '-r', '300', '-f', str(pg), '-l', str(pg), '-png', pdf, tmp + '/p'],
                       check=True, timeout=120)
        for arq in glob.glob(tmp + '/p*'):
            codigos = [b.text for b in zxingcpp.read_barcodes(Image.open(arq))]
            for t in codigos:
                if re.fullmatch(r'\d{11}', t):
                    return t
            for t in codigos:
                m = re.search(r'\b(\d{11})\b', t)
                if m:
                    return m.group(1)
    return None


def ler(pdf):
    """Devolve (itens, paginas_sem_leitura). PDF que não é de etiquetas devolve lista vazia."""
    texto = subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, text=True,
                           check=True, timeout=300).stdout
    pgs = texto.split('\f')
    if pgs and not pgs[-1].strip():
        pgs = pgs[:-1]
    itens, falhas = [], []
    for n, p in enumerate(pgs, 1):
        skus = [{'sku': re.sub(r'\s+', ' ', m.group(1)).strip(), 'qtd': int(m.group(2))} for m in SKU.finditer(p)]
        if not skus:
            falhas.append(n)
            continue
        mt = re.search(r'Pedido:\s*(9998\d{9,12})', p)
        me = re.search(r'Envio:\s*(\d[\d ]{8,14}\d)', p)
        ms = re.search(r'Pedido:\s*(\d{6}[A-Z0-9]{6,10})\b', p)
        if mt:
            t, ref, cli = 'tk', mt.group(1), _nome_dest(p)
        elif me:
            t, ref, cli = 'ml', re.sub(r'\s', '', me.group(1)), _nome_ml(p)
        elif ms:
            t, ref, cli = 'sh', ms.group(1), _nome_dest(p)
        else:
            t, ref, cli = 'ml', _envio_pelo_codigo(pdf, n), ''
        if not ref:
            falhas.append(n)
            continue
        itens.append({'tipo': t, 'ref': ref, 'cliente': cli, 'skus': skus, 'pg': n})
    return itens, falhas

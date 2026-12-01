import base64, hashlib, hmac, json, os, time

_SECRET = os.environ.get('MYFKLAB_AUTH_SECRET', 'myfklab-change-this-secret')

def issue_token(user_id, role, expires=86400):
    payload = {'uid': int(user_id), 'role': role, 'exp': int(time.time()) + expires}
    raw = json.dumps(payload, separators=(',', ':')).encode()
    body = base64.urlsafe_b64encode(raw).decode().rstrip('=')
    sig = hmac.new(_SECRET.encode(), body.encode(), hashlib.sha256).digest()
    return body + '.' + base64.urlsafe_b64encode(sig).decode().rstrip('=')

def verify_token(token):
    try:
        body, encoded_sig = token.split('.', 1)
        expected = hmac.new(_SECRET.encode(), body.encode(), hashlib.sha256).digest()
        supplied = base64.urlsafe_b64decode(encoded_sig + '=' * (-len(encoded_sig) % 4))
        if not hmac.compare_digest(expected, supplied): return None
        payload = json.loads(base64.urlsafe_b64decode(body + '=' * (-len(body) % 4)))
        if int(payload.get('exp', 0)) < int(time.time()): return None
        return payload
    except Exception:
        return None

def bearer(headers):
    value = headers.get('Authorization', '')
    return value[7:].strip() if value.lower().startswith('bearer ') else ''

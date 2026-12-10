"""HTTPS for the controller: a self-signed certificate generated on first start, or your own (--cert/--key).

Agents pin the certificate by its SHA-256 fingerprint, so no CA or domain is needed:
  k6s agent --controller https://k6-controller:5600 --fingerprint SHA256:AB:CD:...
"""
import datetime
import hashlib
import ipaddress
import os
import socket
import ssl

from . import store

CERT_DAYS = 5 * 365


def tls_dir():
    return os.path.join(store.DATA_DIR, "tls")


def fingerprint_der(der):
    h = hashlib.sha256(der).hexdigest().upper()
    return "SHA256:" + ":".join(h[i:i + 2] for i in range(0, len(h), 2))


def fingerprint_file(cert_path):
    with open(cert_path, "r", encoding="ascii") as f:
        pem = f.read()
    # first certificate in the file (the server certificate when a chain follows)
    first = pem[pem.index("-----BEGIN CERTIFICATE-----"):pem.index("-----END CERTIFICATE-----") + 25]
    return fingerprint_der(ssl.PEM_cert_to_DER_cert(first))


def normalize_fingerprint(fp):
    """Accept 'SHA256:AB:CD..', 'ab:cd..' or 'abcd..'; return canonical 'SHA256:AB:CD:..'."""
    s = (fp or "").strip()
    if s.upper().startswith("SHA256:"):
        s = s[7:]
    hexs = s.replace(":", "").replace(" ", "").upper()
    if len(hexs) != 64 or any(c not in "0123456789ABCDEF" for c in hexs):
        raise ValueError("fingerprint must be a SHA-256 hash (64 hex characters), e.g. SHA256:AB:CD:…")
    return "SHA256:" + ":".join(hexs[i:i + 2] for i in range(0, 64, 2))


def _names():
    names, ips = {"localhost"}, {"127.0.0.1", "::1"}
    for n in (socket.gethostname(), socket.getfqdn()):
        if not n or n.endswith((".in-addr.arpa", ".ip6.arpa")):
            continue  # reverse-DNS answers are not names anyone connects to
        names.add(n)
        short = n.split(".")[0]
        if short and not short.isdigit():
            names.add(short)
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None):
            ips.add(info[4][0].split("%")[0])
    except OSError:
        pass
    return sorted(names), sorted(ips)


def ensure_self_signed():
    """(cert_path, key_path) of the controller's own certificate, generating it once."""
    d = tls_dir()
    cert, key = os.path.join(d, "controller.crt"), os.path.join(d, "controller.key")
    if os.path.exists(cert) and os.path.exists(key):
        return cert, key
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.x509.oid import NameOID

    os.makedirs(d, exist_ok=True)
    pk = ec.generate_private_key(ec.SECP256R1())
    host = socket.gethostname() or "k6studio"
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, f"KLA6 controller {host}"[:64])])
    dns, ips = _names()
    san = [x509.DNSName(n) for n in dns]
    for ip in ips:
        try:
            san.append(x509.IPAddress(ipaddress.ip_address(ip)))
        except ValueError:
            pass
    now = datetime.datetime.now(datetime.timezone.utc)
    crt = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(pk.public_key())
           .serial_number(x509.random_serial_number())
           .not_valid_before(now - datetime.timedelta(minutes=5)).not_valid_after(now + datetime.timedelta(days=CERT_DAYS))
           .add_extension(x509.SubjectAlternativeName(san), critical=False)
           .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
           .sign(pk, hashes.SHA256()))
    with open(key, "wb") as f:
        f.write(pk.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    try:
        os.chmod(key, 0o600)
    except OSError:
        pass
    with open(cert, "wb") as f:
        f.write(crt.public_bytes(serialization.Encoding.PEM))
    return cert, key

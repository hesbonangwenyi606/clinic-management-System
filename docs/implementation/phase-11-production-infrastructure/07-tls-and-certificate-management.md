# TLS and certificate management

Nginx loads `fullchain.pem` and `privkey.pem` from the read-only `CMS_TLS_DIR` bind mount. Give UID 101 traversal and read permission on the required paths through ownership or a named ACL. Limit the private key to authorized principals. The edge negotiates TLS 1.2 or 1.3, disables session tickets, and redirects HTTP to the exact configured HTTPS origin with a 308. The HTTP challenge path serves only files beneath `CMS_ACME_DIR`.

For an approved internet-reachable domain, first obtain the certificate from the host using Certbot standalone on port 80 before starting Nginx. This avoids starting Nginx without a key. Install the issued full chain and key into the protected bind directory and start Nginx. Configure Certbot's subsequent renewal to use webroot under `CMS_ACME_DIR`. HTTP-01 suits one publicly reachable hostname without wildcard certificates. DNS-01 remains available for DNS-managed certificates when the host cannot serve challenges and the approved DNS provider supports scoped credentials. See [Certbot's renewal and hooks manual](https://eff-certbot.readthedocs.io/en/stable/using.html#renewing-certificates).

The initial approved-domain issuance, while port 80 is free, uses the standalone authenticator. Set `domain` and `acme_email` to approved values and review the subscriber terms before execution.

```sh
sudo certbot certonly --standalone --cert-name "$domain" -d "$domain" --email "$acme_email"
```

On the approved host, with the edge running, set `domain` to the issued hostname and `CMS_ACME_DIR` to the host webroot. Record the renewal configuration and exercise the challenge before accepting unattended renewal.

```sh
sudo certbot reconfigure --cert-name "$domain" --webroot --webroot-path "$CMS_ACME_DIR"
sudo certbot renew --cert-name "$domain" --dry-run
```

Configure a deploy hook with the protected per-clinic Compose wrapper and the reload procedure below. Exercise the hook separately with the installed certificate pair and confirm the served certificate after reload.

On renewal, stage the new files, validate the matching certificate and private key, preserve the preceding pair, and install both with the same protected permissions. Run `docker compose exec nginx nginx -t -c /tmp/cms-nginx.conf` before `docker compose exec nginx nginx -s reload -c /tmp/cms-nginx.conf`. Check the served certificate afterwards using `openssl s_client -connect "$domain:443" -servername "$domain" -verify_return_error` and inspect expiry with `openssl x509 -noout -dates`. If validation fails, restore the preceding pair and keep the currently loaded configuration. Certbot dry runs and the first public issuance are deployment acceptance steps.

## Isolated local trust

Create a short-lived private verification CA and a leaf certificate with a `DNS:localhost` subject alternative name. Mount the leaf certificate as `fullchain.pem` and its key as `privkey.pem`, then connect to the loopback verification HTTPS port. Pass the private CA certificate to `curl --cacert` and `NODE_EXTRA_CA_CERTS`. For Chromium, import the CA with `certutil -A -t 'C,,'` into a temporary NSS database. If Chromium selects an existing legacy NSS path, bind the temporary database at that path only inside the verifier's mount namespace. This keeps the user's certificate stores unchanged. See the [Chromium local trust documentation](https://chromium.googlesource.com/chromium/src/+/main/docs/linux/cert_management.md).

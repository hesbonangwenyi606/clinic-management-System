# Local email capture

Mailpit v1.34.1 replaces MailHog for supported multi-architecture builds and an actively maintained inbox API. The overlay uses the image manifest digest and binds SMTP and inbox to 127.0.0.1 only. Mail capture uses no relay configuration and no credentials. See [Mailpit Docker configuration](https://mailpit.axllent.org/docs/install/docker/).

```sh
docker compose -f compose.yaml -f compose.mail.yaml up -d mailpit
docker compose -f compose.yaml -f compose.mail.yaml up --build -d
```

Open http://127.0.0.1:8025. SMTP is `mailpit:1025` inside Compose or `localhost:1025` on the host. Set `SMTP_LOCAL_CAPTURE=true`, `SMTP_SECURE=false`, `SMTP_FROM=no-reply@clinic.test` and `APP_PUBLIC_URL=http://localhost:3000`. The production API requires HTTPS application links and separately configured TLS SMTP. Keep the capture overlay out of any production command.

Invitation, verification, recovery and password-change notification use Nodemailer with plain text and HTML. Undelivered public requests retain the same acceptance response. The administrator provisioner gets a delivery status and the account remains available for resend.

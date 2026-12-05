# M-Pesa integration and provider verification

The integration uses Safaricom Express sandbox and fetches OAuth tokens per request. The server owns the endpoint and credentials, and the fee configuration accepts whole KES only. Internal settlement uses integer cents. Phone formats 07, 01, 254 and +254 are normalized only for the M-Pesa payer. The stored amount and payer are checked against named callback metadata.

A random callback URL component is hashed at rest. Authenticated STK query ties success to the checkout ID. Receipt evidence is supplied by the callback. The query fixture supplies no independently verified amount or receipt. Continued provider onboarding must verify merchant identifier behavior, receipt provenance, callback delivery, provider timestamps and approved ingress controls. The sandbox endpoint is hardcoded and disabled when the API runs with `NODE_ENV=production`. Production Daraja onboarding remains unsupported. See [Safaricom Express](https://developer.safaricom.co.ke/apis/mpesa-express-simulate).

Deterministic route-shaped HTTP fixture tests and compiled mock tests do not establish real Daraja behavior. Real sandbox and production transactions were not performed.

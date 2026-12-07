# Same-origin application routing

Build the production web image with the nonsecret build argument `NEXT_PUBLIC_API_URL=/`. The browser helper treats that exact value as a relative base and sends requests to `/api/v1` on the current origin. The development image and compiled-host checks keep their existing loopback API origin. The same-origin web artifact can be promoted between independently configured domains.

```sh
docker build --target web --build-arg NEXT_PUBLIC_API_URL=/ -t "$CMS_WEB_IMAGE" .
```

Use the reviewed application image reference in `CMS_WEB_IMAGE`. The Docker build records the public base in the final web image. Production Compose checks the marker before starting Next.js and rejects images whose marker is absent or differs from `/`. The runtime environment cannot rewrite the browser asset. Set runtime server origins independently through `CMS_PROD_ORIGIN`, which supplies `APP_PUBLIC_URL` for email and `CMS_WEB_ORIGIN` for trusted-origin enforcement. Nginx proxies the unchanged prefix to the API on its private network. Redis and PostgreSQL addresses remain runtime configuration and are absent from the browser API URL.

The frontend unit regression checks the exact relative request target. The browser verifier retains its original HTTP targets and accepts a trusted local HTTPS target only when web and API origins match. Session cookie checks include Secure and the preserved API path on that target.

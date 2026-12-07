#!/bin/sh
set -eu

domain=${CMS_PROD_DOMAIN:?Set CMS_PROD_DOMAIN}
if ! printf '%s\n' "$domain" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$'; then
  echo 'CMS_PROD_DOMAIN must be a lowercase DNS name.' >&2
  exit 1
fi

case "${CMS_PROD_ORIGIN:?Set CMS_PROD_ORIGIN}" in
  "https://$domain") CMS_PUBLIC_PORT=443 ;;
  "https://$domain":*)
    CMS_PUBLIC_PORT=${CMS_PROD_ORIGIN#https://"$domain":}
    if ! printf '%s\n' "$CMS_PUBLIC_PORT" | grep -Eq '^[1-9][0-9]{0,4}$' ||
      [ "$CMS_PUBLIC_PORT" -gt 65535 ]; then
      echo 'CMS_PROD_ORIGIN must contain a valid HTTPS port.' >&2
      exit 1
    fi
    ;;
  *)
    echo 'CMS_PROD_ORIGIN must be the matching HTTPS origin.' >&2
    exit 1
    ;;
esac

CMS_PUBLIC_AUTHORITY=${CMS_PROD_ORIGIN#https://}
export CMS_PUBLIC_PORT CMS_PUBLIC_AUTHORITY
envsubst '${CMS_PROD_DOMAIN} ${CMS_PROD_ORIGIN} ${CMS_PUBLIC_PORT} ${CMS_PUBLIC_AUTHORITY}' \
  < /etc/cms-nginx/nginx.conf.template > /tmp/cms-nginx.conf
nginx -t -c /tmp/cms-nginx.conf
exec nginx -c /tmp/cms-nginx.conf -g 'daemon off;'

FROM nginx/nginx-unprivileged:stable-alpine

COPY docker/nginx-site.conf /etc/nginx/conf.d/default.conf
COPY website/ /srv/blind-up/
COPY app/static/brand/blindup-dark.png app/static/brand/favicon.ico /srv/blind-up/assets/

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1

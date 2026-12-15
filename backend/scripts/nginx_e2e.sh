#!/usr/bin/env bash
# 在 CI 里用仓库的真实 nginx 配置起一个反代，端到端验证转发行为。
#
# 仓库配置写死了生产环境的端口、证书路径和后端端口，这里只做最小替换：
#   - 80/443 换成非特权端口（runner 上无需 root）
#   - 证书路径指向本次生成的自签证书
#   - 后端端口指向 CI 里启动的实例
# 其余内容（proxy_set_header、location、limit_req）原样使用，
# 这样配置里的转发错误才会被这个测试抓到。
set -euo pipefail

work="${1:?usage: nginx_e2e.sh <work-dir> <backend-port> <site-conf> <origin>}"
backend_port="${2:?}"
site_conf="${3:?}"
origin="${4:?}"

mkdir -p "$work/logs" "$work/temp"
cp "$site_conf" "$work/site.conf"

# 端口与证书路径替换。用 sed 而不是重写配置，避免和仓库配置产生分叉。
sed -i \
  -e 's#listen 80;#listen 8080;#' \
  -e 's#listen 443 ssl;#listen 8443 ssl;#' \
  -e "s#/opt/jiuguan/jiuguan-tls/fullchain.pem#$work/fullchain.pem#" \
  -e "s#/opt/jiuguan/jiuguan-tls/privkey.pem#$work/key.pem#" \
  -e "s#http://127.0.0.1:8081#http://127.0.0.1:${backend_port}#g" \
  "$work/site.conf"

openssl req -x509 -newkey rsa:2048 -keyout "$work/key.pem" -out "$work/cert.pem" \
  -days 1 -nodes -subj "/CN=jiuguan.astocklab.com" \
  -addext "subjectAltName=DNS:jiuguan.astocklab.com" 2>/dev/null
cat "$work/cert.pem" "$work/key.pem" > "$work/fullchain.pem"

cat > "$work/nginx.conf" <<EOF
worker_processes 1;
error_log $work/logs/error.log warn;
pid $work/nginx.pid;
events { worker_connections 128; }
http {
    access_log $work/logs/access.log;
    client_body_temp_path $work/temp;
    proxy_temp_path $work/temp;
    fastcgi_temp_path $work/temp;
    uwsgi_temp_path $work/temp;
    scgi_temp_path $work/temp;
    include $work/site.conf;
}
EOF

# 语法检查必须先过：配置写错时，测试失败要能区分「nginx 没起来」和「转发行为不对」。
nginx -t -c "$work/nginx.conf"
nginx -c "$work/nginx.conf"

for attempt in {1..30}; do
  # 接口一律要求登录，匿名读接口返回 401 也说明请求已经转发到后端。
  # 命令替换末尾的 || true 不能省：本脚本带 set -e，nginx 还没起来时 curl 连接失败，
  # 不兜住的话整条赋值会让脚本直接退出，等待重试的循环永远不会执行。
  code=$(curl --silent --insecure --noproxy '*' \
      --resolve jiuguan.astocklab.com:8443:127.0.0.1 \
      --output /dev/null --write-out '%{http_code}' \
      "$origin/api/v1/leaderboards" || true)
  if [ "$code" = "200" ] || [ "$code" = "401" ]; then
    echo "nginx is proxying $origin"
    exit 0
  fi
  sleep 1
done

echo "nginx did not start proxying $origin" >&2
cat "$work/logs/error.log" >&2 || true
exit 1

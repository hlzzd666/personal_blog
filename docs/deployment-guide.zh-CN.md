# Personal Blog 标准部署流程（前后端三端）

> 本文档面向人工维护与 AI Agent 自动化部署。所有服务器路径、服务名与发布流程均以当前生产环境为准；**任何密钥、密码、私钥内容均严禁写入本文档或提交 Git**，执行部署前请从本机私密凭据文件或 `~/.ssh/` 获取登录信息。

---

## 1. 部署架构与生产目录总览

本项目包含三个可独立或联合发布的产物：**博客前台（Web）**、**管理后台（Admin）**、**后端 API（Backend）**。三端均采用 **版本目录 + 软链接原子切换** 的发布方式，便于快速回滚与历史版本清理。

| 模块 | 线上入口 | 软链接路径（当前生效） | 版本存放目录 | 生效方式 |
|---|---|---|---|---|
| 博客前台（Web） | `https://www.ranjl.cn/web/` | `/var/www/personal_blog/web-current` | `/var/www/personal_blog/releases/web-<STAMP>` | Nginx 静态目录 + `nginx -t && systemctl reload nginx` |
| 管理后台（Admin） | `https://www.ranjl.cn/admin/` | `/var/www/personal_blog/admin-current` | `/var/www/personal_blog/releases/admin-<STAMP>` | Nginx 静态目录 + `nginx -t && systemctl reload nginx` |
| 后端 API（Backend） | `https://www.ranjl.cn/api/v1` | `/opt/personal_blog/backend` | `/opt/personal_blog/releases/backend-<STAMP>/backend` | `alembic upgrade head` + `systemctl restart personal-blog-backend` |

### 生产环境关键约束（执行前必读）

1. **禁止覆盖或丢失生产数据**：
   - 后端生产配置 `/opt/personal_blog/backend/.env`（权限 `600`，属主 `personal_blog:personal_blog`）与业务数据目录 `/opt/personal_blog/backend/data/` 位于当前发布版本目录内，**每次切换后端新版本前，必须先从旧版本软链接目标完整复制 `.env` 与 `data/` 到新版本**。
   - 持久化上传目录 `/data/personal_blog/uploads` 独立于代码目录之外，发布时不触碰。
   - 普通图片已迁移至阿里云 OSS（`MEDIA_STORAGE_DRIVER=oss`），不要随意删除 `/etc/nginx/snippets/personal-blog-images-oss.conf` 中的旧路径 302 跳转规则。
2. **禁止上传本地开发与临时文件**：
   - 不上传 `node_modules`、`.venv`、本地 `.env*`、本地 `backend/data`、本地 `backend/uploads`、`__pycache__`、`*.pyc`。
3. **共用服务注意影响面**：
   - 服务器同时承载其他业务项目，**Nginx、MySQL、Redis 为共用组件**。Nginx 变更必须先执行 `nginx -t` 通过后再 `reload`；严禁对 Redis 执行 `FLUSHALL`。
4. **前端基路径已固定**：
   - `web` 生产构建默认使用 `/web/` 基路径，`admin` 生产构建默认使用 `/admin/` 基路径，直接运行 `npm run build` 即可，勿覆盖 `base` 配置。
5. **版本保留策略**：
   - 每次发布完成后，每个模块（`backend-*`、`web-*`、`admin-*`）仅保留 **最新 2 个版本**（当前生效版本 + 1 个历史回滚版本），自动清理更早的历史目录。

---

## 2. 发布前检查（本地）

在项目根目录 `D:\codex-test\personal_blog` 执行：

```powershell
# 1. 检查工作区状态，确认待发布改动清晰
git status --short

# 2. 运行前端代码检查与生产构建（同时验证 TypeScript 类型）
npm run lint
npm run build
```

如需验证后端变更，可先在本地运行后端测试套件后再打包。

---

## 3. 本地打包与上传（Windows PowerShell）

建议将临时压缩包生成在系统临时目录（避免污染仓库工作区），完成后通过 SSH 密钥上传到服务器 `/tmp/`。

> 将下方 `<SSH_KEY>` 替换为本机私钥路径（默认 `C:\Users\Administrator\.ssh\id_rsa`），`<SERVER_HOST>` 替换为生产服务器地址。

```powershell
$deployTmp = Join-Path $env:TEMP "personal-blog-deploy"
New-Item -ItemType Directory -Force $deployTmp | Out-Null

# 打包博客前台（web/dist）
tar -czf "$deployTmp\web.tar.gz" -C web/dist .

# 打包管理后台（admin/dist）
tar -czf "$deployTmp\admin.tar.gz" -C admin/dist .

# 打包 Python 后端（排除本地配置、数据、缓存与上传目录）
tar -czf "$deployTmp\backend.tar.gz" `
  --exclude='backend/.env*' `
  --exclude='backend/data' `
  --exclude='backend/uploads' `
  --exclude='__pycache__' `
  --exclude='*.pyc' `
  backend

# 上传三个发布包至服务器 /tmp/
scp -i "<SSH_KEY>" -o IdentitiesOnly=yes `
  "$deployTmp\web.tar.gz" `
  "$deployTmp\admin.tar.gz" `
  "$deployTmp\backend.tar.gz" `
  root@<SERVER_HOST>:/tmp/
```

---

## 4. 服务器端原子发布与旧版本清理（Bash）

通过 SSH 登录服务器执行，或在本地通过管道一次性远程执行。

> 注意：从 Windows PowerShell 管道发送脚本给远端 `bash -s` 时，务必先把 `\r\n` 替换为 `\n`，避免 CRLF 导致脚本异常。

```bash
set -euo pipefail

STAMP=$(date +%Y%m%d%H%M%S)
echo "=== 开始发布版本: ${STAMP} ==="

# ----------------------------------------
# 4.1 发布后端（保留原生产 .env 与 data/）
# ----------------------------------------
PREV_BACKEND=$(readlink -f /opt/personal_blog/backend)
NEW_BACKEND_ROOT="/opt/personal_blog/releases/backend-${STAMP}"

mkdir -p "${NEW_BACKEND_ROOT}"
tar -xzf /tmp/backend.tar.gz -C "${NEW_BACKEND_ROOT}"

# 从当前生效版本完整拷贝生产配置与业务 JSON 数据
cp -a "${PREV_BACKEND}/.env" "${NEW_BACKEND_ROOT}/backend/.env"
cp -a "${PREV_BACKEND}/data" "${NEW_BACKEND_ROOT}/backend/data"
chown -R personal_blog:personal_blog "${NEW_BACKEND_ROOT}"
chmod 600 "${NEW_BACKEND_ROOT}/backend/.env"

# 仅在 requirements.txt 发生变化时更新 Python 依赖
if ! cmp -s "${PREV_BACKEND}/requirements.txt" "${NEW_BACKEND_ROOT}/backend/requirements.txt"; then
  echo "检测到 requirements.txt 变更，更新虚拟环境依赖..."
  /opt/personal_blog/.venv/bin/pip install -r "${NEW_BACKEND_ROOT}/backend/requirements.txt"
fi

# 原子切换后端软链接、执行数据库迁移并重启服务
ln -sfn "${NEW_BACKEND_ROOT}/backend" /opt/personal_blog/backend
cd /opt/personal_blog
sudo -u personal_blog /opt/personal_blog/.venv/bin/alembic -c backend/alembic.ini upgrade head
systemctl restart personal-blog-backend
sleep 2
systemctl is-active personal-blog-backend
curl -fsS http://127.0.0.1:8000/api/v1/health
echo ""

# ----------------------------------------
# 4.2 发布博客前台与管理后台静态产物
# ----------------------------------------
NEW_WEB="/var/www/personal_blog/releases/web-${STAMP}"
NEW_ADMIN="/var/www/personal_blog/releases/admin-${STAMP}"

mkdir -p "${NEW_WEB}" "${NEW_ADMIN}"
tar -xzf /tmp/web.tar.gz -C "${NEW_WEB}"
tar -xzf /tmp/admin.tar.gz -C "${NEW_ADMIN}"
chmod -R a+rX "${NEW_WEB}" "${NEW_ADMIN}"

ln -sfn "${NEW_WEB}" /var/www/personal_blog/web-current
ln -sfn "${NEW_ADMIN}" /var/www/personal_blog/admin-current

nginx -t
systemctl reload nginx

# ----------------------------------------
# 4.3 清理临时上传包与多余历史版本（保留最新 2 个）
# ----------------------------------------
rm -f /tmp/web.tar.gz /tmp/admin.tar.gz /tmp/backend.tar.gz

prune_releases() {
  local base_dir="$1"
  local pattern="$2"
  local keep_count=2
  local active_target="$3"
  mapfile -t dirs < <(ls -1dt "${base_dir}"/${pattern} 2>/dev/null || true)
  local idx=0
  for d in "${dirs[@]}"; do
    idx=$((idx + 1))
    if [ "${idx}" -gt "${keep_count}" ] && [ "${d}" != "${active_target}" ] && [ "${d}/backend" != "${active_target}" ]; then
      echo "清理历史版本: ${d}"
      rm -rf "${d}"
    fi
  done
}

prune_releases /opt/personal_blog/releases "backend-*" "$(readlink -f /opt/personal_blog/backend)"
prune_releases /var/www/personal_blog/releases "web-*" "$(readlink -f /var/www/personal_blog/web-current)"
prune_releases /var/www/personal_blog/releases "admin-*" "$(readlink -f /var/www/personal_blog/admin-current)"
```

---

## 5. 发布后验收清单

发布完成后，必须执行以下检查确认线上正常：

```bash
# 1. 核对当前生效软链接与剩余版本数量（每类应为 2 个）
readlink -f /opt/personal_blog/backend
readlink -f /var/www/personal_blog/web-current
readlink -f /var/www/personal_blog/admin-current
ls -1t /opt/personal_blog/releases
ls -1t /var/www/personal_blog/releases

# 2. 检查后端服务与每日问答定时器状态
systemctl is-active personal-blog-backend nginx
systemctl is-active personal-blog-daily-learning.timer

# 3. 线上 HTTPS 冒烟测试（统一使用 GET，避免部分接口 HEAD 返回 405）
curl -fsS -o /dev/null -w "health: %{http_code}\n" https://www.ranjl.cn/api/v1/health
curl -fsS -o /dev/null -w "web: %{http_code}\n" https://www.ranjl.cn/web/
curl -fsS -o /dev/null -w "admin: %{http_code}\n" https://www.ranjl.cn/admin/login
curl -fsS -o /dev/null -w "articles: %{http_code}\n" "https://www.ranjl.cn/api/v1/articles?page=1&page_size=2"
```

所有接口与页面返回 `200`，且查看近期后端日志无启动报错即视为发布成功：

```bash
journalctl -u personal-blog-backend -n 50 --no-pager
```

---

## 6. 快速回滚流程

因每端均保留了上一个稳定版本，若发现异常可在 10 秒内切回上一版本：

```bash
# 1. 查看可回滚的历史版本目录名
ls -1t /opt/personal_blog/releases
ls -1t /var/www/personal_blog/releases

# 2. 按需切回软链接（将 <PREV_VERSION> 替换为实际目录名）
ln -sfn /opt/personal_blog/releases/<PREV_BACKEND>/backend /opt/personal_blog/backend
ln -sfn /var/www/personal_blog/releases/<PREV_WEB> /var/www/personal_blog/web-current
ln -sfn /var/www/personal_blog/releases/<PREV_ADMIN> /var/www/personal_blog/admin-current

# 3. 重启/重载服务并复检
systemctl restart personal-blog-backend
nginx -t && systemctl reload nginx
curl -fsS https://www.ranjl.cn/api/v1/health
```

> 若本次发布包含不可逆数据库结构变更（Alembic migration），回滚后端代码前需先评估是否执行对应的 `alembic downgrade`。

---

## 7. 仅单端发布速查

- **只改了博客前台（`web/`）**：仅执行 `npm run build:web` -> 打包上传 `web.tar.gz` -> 解压至 `/var/www/personal_blog/releases/web-<STAMP>` -> 切换 `web-current` -> `nginx -t && systemctl reload nginx` -> 清理多余 `web-*`。
- **只改了管理后台（`admin/`）**：仅执行 `npm run build:admin` -> 打包上传 `admin.tar.gz` -> 解压至 `/var/www/personal_blog/releases/admin-<STAMP>` -> 切换 `admin-current` -> `nginx -t && systemctl reload nginx` -> 清理多余 `admin-*`。
- **只改了后端（`backend/`）**：仅打包上传 `backend.tar.gz` -> 拷贝 `.env` 与 `data/` -> 切换 `/opt/personal_blog/backend` -> `alembic upgrade head` -> `systemctl restart personal-blog-backend` -> 清理多余 `backend-*`。

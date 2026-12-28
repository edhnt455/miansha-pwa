# 面杀 PWA

浏览器玩家端。页面请求发给 PWA 后端的 `/api`、`/ws` 和 `/media`。本仓库的镜像只提供静态页面，并把这三条路径反代到 `API_UPSTREAM`。PWA 前端不包含小程序后端，也不要求小程序后端随前端一起启动。

`shared/api.ts`、体力判断和护甲判断从面杀助手仓库复制。服务端协议变更后，需要把对应文件同步过来再发版。

## 本地开发

使用 Node.js 24.12 以上。

```sh
npm ci
npm run dev
```

打开 `http://127.0.0.1:5173/`。开发服务器把 `/api`、`/ws` 和 `/media` 转到本机 `127.0.0.1:45321`，所以要先启动面杀服务，并配置 `WEB_LOGIN_CODES`。

```sh
npm run check
npm run build
```

## 镜像

多阶段构建：Node 产出 `dist/`，Nginx 提供页面。容器内 `/healthz` 只表示页面进程存活，不检查面杀服务。

`API_UPSTREAM` 不要带末尾斜杠，例如 `http://127.0.0.1:45321`。未设置时入口脚本使用这个地址。host 网络下可直接用回环地址访问同机后端。

本地构建：

```sh
docker build -t miansha-pwa:local .
docker run --rm --network host -e PWA_LISTEN=127.0.0.1:8080 -e API_UPSTREAM=http://127.0.0.1:45321 miansha-pwa:local
```

## 发布到阿里云

工作流是 `.github/workflows/docker-publish.yml`。它在 `main` 上的 `VERSION` 发生变化时运行，也可以在 Actions 页面手动运行。镜像为 Linux amd64，标签是 `VERSION` 里的版本号和 `latest`。

在 GitHub 仓库配置：

| 类型 | 名称 | 示例 |
| --- | --- | --- |
| Variable | `ALIYUN_REGISTRY` | `registry.cn-hangzhou.aliyuncs.com` |
| Variable | `ALIYUN_NAMESPACE` | `skyhook-image` |
| Secret | `ALIYUN_USERNAME` | ACR 登录名 |
| Secret | `ALIYUN_PASSWORD` | ACR 固定密码 |

推送后的镜像地址：

```text
registry.cn-hangzhou.aliyuncs.com/<命名空间>/miansha-pwa:<版本>
```

发布时修改根目录 `VERSION`，使用不带 `v` 的语义版本，然后提交并推到 `main`。不要移动已经发出去的版本标签。只改页面代码、不改 `VERSION` 时，工作流不会推新镜像。

部署时复制 `.env.example` 为 `.env`，填入仓库地址、命名空间、已发布版本、PWA 后端 IP 和端口，然后执行：

```sh
docker compose up -d
```

`compose.yaml` 使用 `network_mode: host`，不再使用 `ports` 端口映射。通过 `.env` 中的 `PWA_LISTEN` 指定宿主机监听地址和端口，例如 `0.0.0.0:16667`。浏览器访问对应地址。登录码仍由面杀服务的 `WEB_LOGIN_CODES` 决定，不要写进这个仓库。

## NAS 部署

NAS 的 PWA 和后端使用 Linux host 网络。先启动同机后端，确认 `http://127.0.0.1:45321/health` 返回成功，再在 PWA 源码目录执行 `docker compose -f compose.nas.yaml up -d --build`。PWA 监听 8080，Nginx 将 API、媒体及 WebSocket 转至 45321。原 HTTPS 入口可继续反代 8080。

旧镜像在容器内监听 80，不能直接配合新的 host 网络使用。常规 Compose 拉取镜像时，请指定包含本次 Nginx 改动的版本。回滚时同时恢复旧镜像、端口映射和上游地址。切换上游不会迁移华为云数据库或媒体。

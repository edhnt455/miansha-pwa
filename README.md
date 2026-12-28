# 面杀 PWA

浏览器玩家端。页面请求发给 PWA 后端的 `/api`、`/ws` 和 `/media`。本仓库的镜像只提供静态页面，并把这三条路径反代到 `API_UPSTREAM`。PWA 前端不包含小程序后端，也不要求小程序后端随前端一起启动。

`shared/api.ts`、体力判断和护甲判断从面杀助手仓库复制。服务端协议变更后，需要把对应文件同步过来再发版。

## 本地开发

使用 Node.js 24.12 以上。

```sh
npm ci
npm run dev
```

打开 `http://127.0.0.1:5173/`。开发服务器把 `/api`、`/ws` 和 `/media` 转到本机 `127.0.0.1:3030`，所以要先启动面杀服务，并配置 `WEB_LOGIN_CODES`。

```sh
npm run check
npm run build
```

## 镜像

多阶段构建：Node 产出 `dist/`，Nginx 提供页面。容器内 `/healthz` 只表示页面进程存活，不检查面杀服务。

`API_UPSTREAM` 不要带末尾斜杠，例如 `http://127.0.0.1:3030`。未设置时入口脚本使用这个地址。容器访问宿主机上的服务时，用 `http://host.docker.internal:3030`。

本地构建：

```sh
docker build -t miansha-pwa:local .
docker run --rm -p 127.0.0.1:8080:80 -e API_UPSTREAM=http://host.docker.internal:3030 miansha-pwa:local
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

浏览器访问 `http://127.0.0.1:8080/`。登录码仍由面杀服务的 `WEB_LOGIN_CODES` 决定，不要写进这个仓库。

## NAS 部署

如果使用 `compose.nas.yaml`，PWA 只部署在 NAS，后端继续使用华为云上的统一开发服务。当前容器通过 `http://123.60.67.227:80` 访问后端，PWA 对外地址由 fnkncok 提供，为 `https://miansha.hejiale.vip:16667`。不在 NAS 启动第二套数据库或业务服务。修改 Compose 配置后，在 NAS 的容器管理界面重新部署 `miansha-pwa`，让新配置生效。

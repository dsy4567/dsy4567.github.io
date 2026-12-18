#!/bin/bash
set -e

# 仅用于本人开发机：注入本地网络代理环境变量后再运行 issue-to-blog
export HTTP_PROXY=
export HTTPS_PROXY=
export NO_PROXY=
export NODE_USE_ENV_PROXY=1

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
exec node "$repo_root/tools/issue-to-blog.js" "$@"

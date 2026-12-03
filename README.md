# 行情镜 · Stock Lens

输入股票代码，查看模拟报价、收盘价走势和成交量。可查询 `AAPL`、`NVDA`、`MSFT`、`0700.HK`、`600519.SH` 等代码。数据由后端生成，行情页标明样本日期。

## 启动

需要 Node.js 22 或更新版本。项目没有第三方依赖。

```bash
npm start
```

打开 [http://127.0.0.1:3000](http://127.0.0.1:3000)。本地启动同时监听 Web 端口 3000 和 API 端口 3101。浏览器向 Web 服务请求 `/api/`，Web 服务将请求转给独立监听的 API。也可以用两个终端分别运行 `npm run api` 和 `npm run web`。

## 接口

| 请求 | 返回 |
| --- | --- |
| `POST /api/quote`（JSON 请求体 `{"symbol":"AAPL"}`） | 网页使用的模拟行情接口 |
| `GET /api/quote?symbol=AAPL` | 股票资料、报价、涨跌幅和 30 个样本交易日 |
| `GET /api/health` | 接口状态 |

股票代码支持英文字母、数字及一个点号或连字符后缀。后端会去除首尾空格并转换为大写。无效代码返回 HTTP 400 和可读提示。

网页通过同源请求体发送股票代码，接口响应禁止缓存。应用只生成模拟行情，查询过程没有账户信息采集或查询记录存储。

## 检查与构建

```bash
npm test
npm run build
```

`frontend/` 存放 HTML、CSS 和浏览器脚本，`backend/` 存放 API 与模拟行情逻辑。构建生成 `dist/server/index.js`，用于在 Sites Worker 上提供页面和同源 API。

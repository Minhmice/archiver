# Local development

Install dependencies from workspace root:

```sh
npm install
```

Run Vite web app on `http://localhost:5173`:

```sh
npm run dev:web
```

Run Hono API on `http://localhost:8787`:

```sh
npm run dev:server
```

Health check:

```sh
curl http://localhost:8787/health
```

Build all workspaces and run focused tests:

```sh
npm run build
npm test
```

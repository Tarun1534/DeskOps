# DeskOps Phase 1: Operations Runbook

## 1. Local Development & Startup

### Prerequisites
- Node.js 22+ / 24+
- Docker & Docker Compose (optional for containerized PostgreSQL/Redis)

### Running Locally
```bash
# 1. Install dependencies
cd api && npm install
cd ../web && npm install

# 2. Run API Tests (100% passing)
cd api && npm test

# 3. Start API (Port 4000)
cd api && npm run dev

# 4. Start Web (Port 5173)
cd web && npm run dev
```

### Docker Compose
```bash
docker compose up --build -d
```
Access endpoints:
- Web App: `http://localhost:5173`
- API Health Check: `http://localhost:4000/health`
- API Readiness Probe: `http://localhost:4000/ready`
- OpenAPI Swagger Docs: `http://localhost:4000/docs` (JSON: `/docs.json`)
- Postman Collection: [`docs/deskops-postman-collection.json`](./deskops-postman-collection.json)

---

## 2. Production Deployment on Render (`render.yaml`)

1. Ensure `main` branch and tag `v1.0.0` are pushed to GitHub (`Tarun1534/DeskOps`) with passing CI (`.github/workflows/ci.yml`).
2. In Render Dashboard, select **New + -> Blueprint** and connect the repository.
3. Render reads [`render.yaml`](../render.yaml) to provision:
   - `deskops-db` (PostgreSQL)
   - `deskops-redis` (Redis)
   - `deskops-api` (Unified Node.js API + built React SPA served with `SERVE_STATIC=true`)
4. Verify production probes:
   - `GET https://<render-url>/health` -> `200 OK`
   - `GET https://<render-url>/docs` -> Swagger UI

---

## 3. Seed Accounts & Test Logins (Labelled Sample Data)

All test accounts use password: `Password@123`

| Role | Name | Email | Organization |
| :--- | :--- | :--- | :--- |
| **Org Admin** | Ananya Deshpande | `admin@lumenhatch.com` | Lumen Hatch Workspaces |
| **Desk Staff** | Devin DeskStaff | `staff@lumenhatch.com` | Lumen Hatch Workspaces |
| **Technician 1** | Alex Technician | `tech1@lumenhatch.com` | Lumen Hatch Workspaces |
| **Technician 2** | Sam Technician | `tech2@lumenhatch.com` | Lumen Hatch Workspaces |
| **Resident** | Rohan Member (Suite 101) | `resident@lumenhatch.com` | Lumen Hatch Workspaces |
| **Org 2 Admin** | Greenfield Admin | `admin@greenfield.com` | Greenfield Facilities (Isolation Test) |

---

## 4. Operations Procedures

### A. Secret Rotation
1. Update `JWT_SECRET` and `JWT_REFRESH_SECRET` in Render environment variables / secrets manager.
2. Existing access tokens expire within 15 minutes.
3. Clients rotate refresh tokens via `POST /api/v1/auth/refresh` or re-authenticate.

### B. Rollback Procedure
1. In Render Dashboard -> `deskops-api` -> **Events**, click **Rollback** on the previous healthy deploy, OR redeploy Git tag `v1.0.0`.
2. Verify `/health` and `/ready` return `200 OK`.

### C. Replaying a Dead-Letter Job (DLQ) — Worker Stops Mid-Job Recovery
When background tasks fail repeatedly after 3 exponential backoff retries, they land in the Dead-Letter Queue.
1. Authenticate as `ORG_ADMIN`.
2. Inspect failed jobs in the UI (**Admin & DLQ** tab) or at `GET /api/v1/admin/dlq`.
3. Replay failed job via the **Replay Job** button or:
   ```bash
   curl -X POST https://<render-url>/api/v1/admin/dlq/<dlqId>/replay \
     -H "Authorization: Bearer <ADMIN_TOKEN>"
   ```

### D. Health & Readiness Verification
- Health probe: `GET /health` -> `200 OK`
- Readiness probe: `GET /ready` -> `200 OK`

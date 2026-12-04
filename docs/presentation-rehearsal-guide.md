# DeskOps Phase 1: Live Presentation Rehearsal & Submission Guide

**Release:** `v1.0.0` | **Client:** **Lumen Hatch Workspaces** (*Ananya Deshpande, Head of Facilities Operations*)  
**Submission Window:** 2 Dec 2026 – 7 Dec 2026 (11:59 pm IST)

---

## 1. Live Presentation Structure (Module + Platform + Client Rule + "What If")

### Part A: Identity & Security (`api/src/modules/auth`, `api/src/middleware`)
* **Module Owned:** Authentication, organisations (tenants), roles & permissions (`ORG_ADMIN`, `DESK_STAFF`, `TECHNICIAN`, `RESIDENT`).
* **Platform Area:** Security (OWASP headers via `helmet`, CORS allow-list, bcrypt password hashing, JWT access + rotated refresh tokens, secret scanning in CI).
* **Key Walkthrough Points:**
  - `tenantMiddleware` derives `organisationId` exclusively from the verified JWT payload (`req.user.organisationId`), never trusting client-supplied IDs on authenticated routes.
  - Cross-tenant read (`tenant-isolation.test.ts`): Org A requesting Org B's ticket ID receives **HTTP 404** (`TICKET_NOT_FOUND`), preventing existence enumeration.
  - RBAC matrix (`rbac-permissions.test.ts`): `RESIDENT` receives **HTTP 403** on triage, assign, or internal comments.

### Part B: Tickets Core, Concurrency & CR-1 Merge (`api/src/modules/tickets`, `api/src/database/dataStore.ts`)
* **Module Owned:** Ticket creation, strict 7-state machine, immutable `TicketEvent` timeline, CR-1 duplicate merge, and request portal UI.
* **Platform Area:** Data integrity, schema (`api/prisma/schema.prisma`), indexes, cursor pagination (`createdAt`, `id`).
* **Key Walkthrough Points:**
  - **Strict State Machine (`FR-1.02`):** `NEW -> TRIAGED -> ASSIGNED -> IN_PROGRESS -> ON_HOLD -> RESOLVED -> CLOSED`, with reopen to `TRIAGED` inside the configurable 7-day window. Illegal transitions (e.g. `NEW -> RESOLVED`) are rejected with **HTTP 400**.
  - **20-Parallel Assignment Concurrency (`AC-1.2` / `NFR-03`):** Explain `atomicAssignTicket` locking + optimistic `version` increment. In `concurrency.test.ts`, 20 simultaneous requests produce **1** HTTP 200 assignment and **19** HTTP 409 conflicts, writing exactly **1** `ASSIGNED` event.
  - **CR-1 Merge Duplicates (`AC-1.4`):** `POST /api/v1/tickets/:id/merge` closes the duplicate (`status = CLOSED`, `isDuplicate = true`, `mergedIntoTicketId`), moves comments with `[Merged from #...]` provenance, and deduplicates watchers.

### Part C: Email-to-Ticket, Attachments, Real-Time & Workers (`webhooks`, `attachments`, `comments`, `realtime`, `workers`)
* **Module Owned:** Inbound email webhook (`FR-1.05`), presigned attachments (`FR-1.04`), Socket.io real-time updates (`FR-1.06`), public/internal comments (`FR-1.07`).
* **Platform Area:** Asynchronous BullMQ workers, exponential backoff retries, Dead-Letter Queue (DLQ).
* **Key Walkthrough Points:**
  - **Inbound Email Webhook:** Accepts standard, Postmark (`From`, `Subject`, `TextBody`, `MessageID`), and Mailgun payloads; deduplicates by `MessageID`; threads onto existing ticket if `[#<ticketNumber>]` is in the subject, or creates a new `NEW` ticket otherwise.
  - **Public vs Internal Comments + Real-Time Isolation:** Internal comments (`isInternal: true`) are filtered out in `GET /comments` for residents AND emitted via `emitStaffOnlyEvent` solely to `tenant:<id>:staff` Socket.io rooms so residents never receive internal staff notes over WebSockets.
  - **Attachments:** Enforces 10 MB limit and MIME whitelist (`image/jpeg`, `image/png`, `application/pdf`) server-side before returning presigned URLs, then dispatches thumbnail generation.

### Part D: Client-Specific Rule — Lumen Hatch Workspaces (`api/src/modules/bookings/booking.service.ts`)
* **Rule:** *"Our members book desks and meeting rooms by the day, and each room has a fixed daily booking window. When a repair ticket is raised for a room, it must be scheduled into a gap that does not overlap any booking."*
* **Code Walkthrough:**
  - `MeetingRoom` stores `dailyWindowStart` (`08:00`) and `dailyWindowEnd` (`20:00`).
  - `BookingService.validateRepairSchedule` validates: (1) repair falls inside room daily hours, (2) no overlap (`repairStart < booking.endTime && repairEnd > booking.startTime`) against confirmed `RoomBooking` records, and (3) no overlap against existing scheduled repairs.
  - Overlap returns **HTTP 409 (`BOOKING_CONFLICT`)** naming the conflicting member booking.
  - UI **Lumen Hatch Room Gaps** tab calculates and renders safe maintenance gaps live.

### Part E: "What If" Scenario — Worker Stops Mid-Job (`NFR-06` Verification)
* **Question:** *"What happens if the BullMQ thumbnail worker crashes or stops mid-job?"*
* **Answer & Live Demo Steps:**
  1. Switch role to **Admin (Ananya Deshpande)** and open the **Admin & DLQ** tab.
  2. Click **"Simulate Worker Stops Mid-Job"** (calls `POST /api/v1/admin/dlq/simulate-failure`).
  3. Explain what happens internally in `ThumbnailWorker.executeJobWithRetries`:
     - The attachment remains safely persisted in `PENDING` state—zero ticket data or file metadata is lost.
     - The worker catches the crash/error and retries with **exponential backoff** (`100ms`, `200ms`, `400ms`, up to `MAX_ATTEMPTS = 3`).
     - After exhausting retries, the job is moved into `DeadLetterJob` (DLQ) with full payload and `errorReason` so nothing silently vanishes.
  4. Click **"Replay Job"** on the DLQ item (calls `POST /api/v1/admin/dlq/:id/replay`).
  5. Show that the job executes cleanly, sets `replayedAt`, generates the `thumbnailUrl`, transitions attachment status to `VERIFIED`, and records `DLQ_JOB_REPLAYED` in the **Tenant Audit Trail**.

---

## 2. Production Deployment on Render & Video Upload Checklist

### A. Deploying to Render Production
1. Push branch `main` and tag `v1.0.0` to GitHub (`git push origin main --tags`).
2. In Render Dashboard: **New + -> Blueprint**, connect `Tarun1534/DeskOps`, and apply [`render.yaml`](../render.yaml).
3. Render automatically provisions PostgreSQL (`deskops-db`), Redis (`deskops-redis`), and builds + starts the unified web/API service (`SERVE_STATIC=true`) with `/health`, `/docs`, and the React SPA.
4. Verify live production URLs:
   - App UI: `https://<your-render-app>.onrender.com`
   - OpenAPI Docs: `https://<your-render-app>.onrender.com/docs`
   - Health Probe: `https://<your-render-app>.onrender.com/health`
5. Test Logins (Password for all: `Password@123`):
   - `ORG_ADMIN`: `admin@lumenhatch.com`
   - `DESK_STAFF`: `staff@lumenhatch.com`
   - `TECHNICIAN`: `tech1@lumenhatch.com`
   - `RESIDENT`: `resident@lumenhatch.com`

### B. Demo Video, Feedback Video & Report Upload Checklist
- [ ] **Demo Video (3–5 min):** Screen recording on the live Render production URL showing:
  1. Resident creating a ticket -> Staff triaging & assigning -> Technician putting on hold & resolving -> Staff closing & reopening.
  2. Public vs Internal comments + Real-time Socket.io update across two browser tabs.
  3. Inbound Email webhook creating a ticket and threading a reply via `[#1001]`.
  4. Lumen Hatch Room Gaps: conflict rejection (`409`) vs open-gap scheduling (`201`).
  5. CR-1 Merge Duplicate closing duplicate and moving comments/watchers.
  6. Admin DLQ tab: "Simulate Worker Stops Mid-Job" -> "Replay Job".
- [ ] **Feedback Video (1–2 min):** Brief team reflection covering what went well, concurrency/multi-tenancy lessons learned, and Phase 2 readiness.
- [ ] **Reports Uploaded on LogicVeda:**
  - Lighthouse Report (`docs/lighthouse-report.md` / `.html`)
  - Test Report (`docs/test-report.md`)
  - Release Notes (`docs/release-notes-v1.0.0.md`) & Operations Runbook (`docs/runbook.md`)

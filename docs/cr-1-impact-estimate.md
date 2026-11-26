# Change Request Impact Estimate: CR-1 (Merge Duplicate Tickets)

- **Project:** DeskOps: Service Desk Platform with an SLA Engine
- **Phase:** 1 — Ticketing Core
- **Change Request ID:** CR-1
- **Issue Date:** 21 November 2026
- **Prepared By:** Batch 1.1 — Team 2

---

## 1. Description of Change
The client requested the ability to merge duplicate maintenance tickets into a single canonical ticket. When a merge occurs:
1. The duplicate ticket must close immediately (`status = CLOSED`, `isDuplicate = true`, `mergedIntoTicketId = originalId`).
2. All comments from the duplicate ticket must move to the original ticket, preserving author, original timestamps, and a visual provenance marker `[Merged from #...]`.
3. All watchers subscribed to the duplicate ticket must move to the original ticket, deduplicating any existing watchers.
4. Historical event logs on both tickets must be preserved and appended with immutable audit events (`MERGED_INTO` on the duplicate, `MERGED_SOURCE` on the original).
5. The API must reject invalid merges: merging a ticket into itself, cross-tenant merges, circular merges, and merging already closed/duplicate tickets.

---

## 2. What Changes (Architectural & Code Impact)

### Data Layer (`schema.prisma` & `dataStore.ts`)
* `Ticket` model updated with `mergedIntoTicketId` foreign key and `isDuplicate: Boolean` flag.
* Indexing added on `mergedIntoTicketId` and `organisationId`.
* `TicketWatcher` records migrated atomically within the same database transaction.

### Service & API Layer (`api/src/modules/tickets/`)
* Endpoint `POST /api/v1/tickets/:id/merge` accepting `{ duplicateTicketId: string }`.
* Permission: restricted to `ORG_ADMIN` and `DESK_STAFF` (enforced via RBAC middleware).
* Validation:
  - Both tickets must belong to the caller's tenant (`organisationId`).
  - Original and duplicate must be distinct.
  - Duplicate cannot already be closed or duplicate.
* Transactional atomicity: updates status, migrates comments, migrates watchers, appends `TicketEvent` records on both tickets, and updates `version` numbers.
* Socket.io emits `ticket:updated` for both tickets to update connected clients in real time.

### User Interface (`web/src/App.tsx`)
* Added **"Merge Duplicate (CR-1)"** action button in the Ticket Detail pane for staff and admins.
* Modal dialog to select duplicate ticket from open tickets in the current tenant.
* Merged comments display with distinct indicator `[Merged from #...]`.

---

## 3. Effort Breakdown

| Component | Tasks | Effort (Hours) |
| :--- | :--- | :--- |
| **Backend Service** | `TicketService.mergeTickets` logic, transactional locking, validation | 4h |
| **API & Routing** | Zod validator `MergeTicketSchema`, controller, route guard | 2h |
| **Automated Testing** | Vitest unit & integration tests covering closure, comments, watchers, events | 3h |
| **Frontend UI** | Modal dialog, state refresh, Socket.io event listener | 3h |
| **Documentation** | Release notes, ADR update, impact estimate | 2h |
| **Total Effort** | | **14 hours (~2 engineering days)** |

---

## 4. Risk Analysis & Mitigation

| Risk | Impact | Likelihood | Mitigation Strategy |
| :--- | :--- | :--- | :--- |
| **Deadlock on concurrent merges** | High | Low | Lock rows in deterministic ID order (`id1 < id2`) within the transaction. |
| **Cross-Tenant Data Leakage** | Critical | Low | Strict tenant middleware scoping (`ticket.organisationId === tenantId`) verified prior to executing merge. |
| **Circular Merges (A &rarr; B &rarr; A)** | High | Low | Disallow merging if target ticket has `mergedIntoTicketId != null` or `isDuplicate == true`. |
| **Loss of Original Provenance** | Medium | Medium | Prefix migrated comment content with `[Merged from #<number>]` and preserve original comment author and timestamp. |
| **Duplicate Watcher Conflicts** | Low | High | Use `ON CONFLICT DO NOTHING` / deduplication check before associating user with canonical ticket. |

---

## 5. Re-Planned Sprint Schedule

* **21 Nov 2026:** CR-1 issued by client; Impact estimate written and approved.
* **22 Nov 2026:** Schema update and backend service implementation (`mergeTickets`).
* **23 Nov 2026:** Comprehensive automated test suite (`test/cr1-merge.test.ts`).
* **24 Nov 2026:** Frontend merge modal integration and live demo verification.
* **25 Nov 2026:** Code review, CI pass, and inclusion in v1.0.0 release candidate.

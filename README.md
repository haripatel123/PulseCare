<div align="center">

<img src="apps/frontend/public/favicon.svg" alt="PulseCare Logo" width="68" height="68" />

# PulseCare

### Smart Healthcare Appointment, AI Triage, Telehealth & Pharmacy Platform

**Group 6 · IT314 Software Engineering**

[![Live App](https://img.shields.io/badge/Live_Demo-Vercel-000000?style=flat-square&logo=vercel&logoColor=white)](https://smart-healthcare-appointment-wheat.vercel.app)
[![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vite.dev/)
[![Spring Boot](https://img.shields.io/badge/Spring_Boot-3.3.5-6DB33F?style=flat-square&logo=springboot&logoColor=white)](https://spring.io/projects/spring-boot)
[![Java](https://img.shields.io/badge/Java-21-ED8B00?style=flat-square&logo=openjdk&logoColor=white)](https://openjdk.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Python_3.11-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-7-DC382D?style=flat-square&logo=redis&logoColor=white)](https://redis.io/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com/)

PulseCare is a full-stack clinical operations and telehealth platform built with a **modular-monolith Spring Boot API**, **specialized FastAPI + LangGraph AI microservices**, and a **React 19 + TypeScript SPA**. It unifies AI-assisted symptom triage, concurrency-safe appointment booking, live waiting queues, peer-to-peer WebRTC video consultations, automated clinical summaries, signed PDF e-prescriptions, medical records management, and an integrated pharmacy.

[Architecture](#architecture) · [Core Features](#core-features) · [Engineering & Resilience](#engineering--resilience-details) · [Tech Stack](#tech-stack) · [Database Design](#database-design) · [API Reference](#api-reference) · [Quick Start](#quick-start) · [Testing & QA](#testing--quality-assurance)

</div>

> **Medical Disclaimer:** PulseCare is an academic and portfolio software engineering project. All AI triage classifications, queue recommendations, and consultation summaries are **advisory only**; licensed clinicians retain full authority over all medical decisions.

---

## Architecture

PulseCare is structured as four collaborating applications backed by PostgreSQL, Redis, and optional cloud/event infrastructure:

1. **Frontend SPA (`apps/frontend`)** — 75 TypeScript/TSX modules built with React 19, Vite 8, and React Router 7, deployed on Vercel (`smart-healthcare-appointment-wheat.vercel.app`).
2. **Core Clinical & Commerce API (`apps/backend`)** — 244 Java 21 source files organized into 7 vertical domain modules (`auth`, `user`, `clinic`, `pharmacy`, `payment`, `notification`, `common`) with 26 REST controllers, 30 JPA entities, and 36 Flyway migrations (`V1`–`V33`).
3. **Clinical AI & Live-DB Chatbot Service (`apps/ai-service`)** — FastAPI + LangChain + LangGraph microservice providing pre-visit symptom triage, pre-visit patient history briefs, doctor queue advising, 5-node consultation summarization, and live-DB SSE chat (`/chatbot/*`).
4. **Standalone Conversational RAG Chatbot (`apps/chatbot`)** — FastAPI + 10-node LangGraph agentic workflow with hybrid retrieval (dense cosine similarity + BM25 + Reciprocal Rank Fusion + CRAG document grading), SSE streaming, and user-scoped memory.

### System & Deployment Topology

```mermaid
flowchart LR
    U["🌐 React 19 + Vite Frontend<br/>:5173"] -->|REST / JWT / WebRTC Signaling| B["☕ Spring Boot 3.3.5 Backend<br/>:8080"]
    B -->|JPA / Flyway V1..V33| DB[("🐘 PostgreSQL 16<br/>:5432")]
    B -->|Slot Holds & Signaling| R[("⚡ Redis 7<br/>:6379")]
    B -->|Triage / Queue Advice / Summaries| AI["🤖 FastAPI + LangGraph AI<br/>:8001"]
    B -.->|Optional S3 Receipts| S3[("🪣 MinIO / Silo S3<br/>:9000")]
    B -.->|Optional| EXT["☁️ SMTP · Razorpay · Cloudinary"]
    AI -.->|Optional LLM| LLM["✨ Gemini / OpenRouter"]
```

### Environment Routing Matrix

| Environment | Frontend Origin | `/api/*` Target | `/ai/*` Target | Chatbot Target |
| :--- | :--- | :--- | :--- | :--- |
| **Production (Vercel + Render)** | Vercel Edge URL | Render Backend (`/api/:path*` via `vercel.json`) | Render AI Service (`/:path*` via `vercel.json`) | `/ai/chatbot` (overridable via `VITE_CHATBOT_API_URL`) |
| **Local Vite Dev (`vite.config.ts`)** | `http://localhost:5173` | `http://127.0.0.1:8080` | `http://127.0.0.1:8001` (strips `/ai` prefix) | `http://127.0.0.1:8001/chatbot` or `:8000` |
| **Docker Compose (`--profile full`)** | `http://localhost:5173` | `http://backend:8080` | `http://ai-service:8001` | `http://ai-service:8001/chatbot` |
| **Automated Tests** | `jsdom` / Playwright | H2 PostgreSQL-mode (`healthcare_test`) | `MockRestServiceServer` / fallback | `TestClient` + SQLite |

---

## Core Features

### 1. Authentication, RBAC & Multi-Path Password Recovery (`auth`)
- **Role-Based Portals:** Strict separation for `PATIENT`, `DOCTOR`, `PHARMACIST`, and `ADMIN` enforced via Spring Security 6 (`@PreAuthorize`) and React `ProtectedRoute`.
- **Stateless JWT & Refresh Rotation:** 15-minute HS256 JWT access tokens paired with 7-day SHA-256 hashed rotating refresh tokens (`refresh_tokens`), supporting full session revocation on logout or password reset.
- **Three Password Reset Flows:**
  - **6-Digit Email OTP:** Bound to `SHA-256(userId + ":" + otp)` in `password_reset_tokens` (`/otp-request`, `/verify-otp`, `/confirm-otp`).
  - **Single-Use Reset Link:** Tokenized email link (`/auth/reset-password?token=...`).
  - **Instant Reset:** Configurable direct reset endpoint (`/api/auth/password-reset/instant`, gated by `INSTANT_PASSWORD_RESET_ENABLED`).
- **Rate Limiting & Password Policy:** `AuthRateLimitService` throttles repeated login/reset attempts (`HTTP 429`); strong password rules (8+ chars, upper, lower, digit, special char) are enforced identically on backend DTOs and frontend `PasswordStrengthMeter`.

### 2. Doctor Discovery, Recurring Schedules & Leave Management (`clinic`)
- **Hospital & Doctor Directory:** Seeded with hospital datasets via Apache Commons CSV (`hospitals.csv`), supporting search and filtering by specialty, hospital affiliation, consultation mode, and availability.
- **Schedule Templates & Leaves:** Clinicians configure recurring weekly availability templates (`doctor_schedule_templates`), generate discrete slots (`doctor_slots` with `is_active` toggle in `V33`), and block dates via `doctor_leaves` (`V28`).
- **Admin Verification & Reapply Workflow:** New doctors undergo admin review; `REJECTED` or `SUSPENDED` clinicians can update credentials and reapply.

### 3. Capacity-Managed Windows & Live Waiting Queue (`clinic`)
- **Concurrency-Safe Window Booking:** Appointments book into 1-hour `appointment_windows` (default capacity `6`) protected by pessimistic database locks (`FOR UPDATE`) and Redis 2-phase soft-holds. Cancellations atomically release window capacity.
- **Scheduled vs. Live Queue Lifecycle:** Future appointments stay in `SCHEDULED` without cluttering the clinician's live queue. Check-in opens automatically 15 minutes prior (`CHECK_IN_OPEN`), transitioning patients into `WAITING`.
- **Atomic Claim, Release & Audit Trail:** Doctors claim waiting patients (`DOCTOR_READY` / `CLAIMED`) under pessimistic locking, release them back to the queue, or mark visits `COMPLETED` / `NO_SHOW`. Every transition is persisted in `queue_audit_events`.
- **Early Consultation Invitations:** Doctors can invite scheduled future-window patients early (`/api/v1/early-invitations`); accepting moves the patient into `WAITING`, while declining or expiry preserves their original slot.

### 4. Peer-to-Peer WebRTC Video Consultations (`clinic`)
- **Live Media & Signaling:** Built on browser `RTCPeerConnection` (Google STUN + optional TURN) with backend-mediated signaling (`SDP_OFFER`, `SDP_ANSWER`, `ICE_CANDIDATE`, `PEER_READY`, `MEDIA_STATE`, `END_CALL`) backed by Redis sorted sets and local queue fallback.
- **In-Call Collaboration:** Real-time screen sharing, durable in-call text chat (`CHAT`), Web Speech API (`SpeechRecognition`) live captions (`TRANSCRIPT_CHUNK`), and an automatic animated canvas/audio fallback stream when no physical camera or microphone is present.

### 5. Clinical AI Microservice & RAG Chatbot (`apps/ai-service` & `apps/chatbot`)
- **Pre-Visit Symptom Triage (`/triage-assess`):** Classifies symptoms into `EMERGENCY`, `URGENT`, or `ROUTINE` with suggested specialty, rationale, and red flags. Wrapped by backend `TriageService` with a **deterministic safety floor** that can upgrade urgency (never downgrade).
- **5-Node Consultation Summarizer (`/summarize-consultation`):** LangGraph pipeline (`clean_and_normalize_transcript` -> `condense_transcript` / `map_reduce_condense_transcript` -> `synthesize_clinical_summary` -> `verify_and_enforce_guardrails`) that extracts key clinical takeaways while strictly preserving clinician-entered vitals, notes, prescriptions, and follow-up instructions.
- **Pre-Visit Patient History Brief (`/summarize-patient-history`):** Synthesizes prior visits, medications, and intake questionnaires for the attending clinician before the consultation starts.
- **AI Queue Advisor (`/queue-advisor`):** Evaluates the active waiting room and recommends priority ordering based on clinical severity and red flags.
- **Dual Chatbot Architecture:**
  - `apps/ai-service/chatbot.py`: Live-DB-backed SSE assistant querying real doctors, hospitals, pharmacy catalog, and authenticated patient appointments.
  - `apps/chatbot`: 10-node LangGraph RAG pipeline (`input_guard` -> `emergency_detector` -> `query_understanding` -> `router` -> `retriever` <-> `document_grader` -> `tool_executor` -> `answer_generator` -> `grounding_verifier` -> `safety_postprocessor`).

### 6. E-Prescriptions, PDFs, Pharmacy & Payments (`clinic`, `pharmacy`, `payment`)
- **Digitally Signed E-Prescriptions:** Doctors author itemized prescriptions with multi-timing meal instructions (`PrescriptionEditor`); OpenPDF (`2.0.3`) generates printable PDF prescriptions featuring clinic headers, Rx emblem, doctor license number, and a SHA-256 verification seal.
- **Integrated Pharmacy Commerce:** Patients browse `medicine_catalog`, add prescribed medicines to `pharmacy_carts` in **one click** (`addPrescriptionToCart`), place orders (`pharmacy_commerce_orders`) with atomic stock deduction, track fulfillment with `PHARMACIST` status updates, and download GST-compliant tax invoice PDFs (`PharmacyInvoicePdfService`).
- **Razorpay Payments & Tiered Refunds:** Creates Razorpay orders, verifies HMAC-SHA256 signatures with anti-replay checks, processes 4-tier and complimentary cancellation refunds (`RefundService`), generates consultation receipt PDFs (`PdfReceiptGeneratorService`), and persists `OutboxEvent` records for reliable async email/WhatsApp dispatch.

### 7. Medical Records Vault, Notifications & Compliance (`clinic`, `notification`, `user`)
- **Medical Records Vault (`/patient/records`):** Patients upload `BLOOD_REPORT`, `MRI`, `XRAY`, `PRESCRIPTION`, and `OTHER` documents with in-browser modal preview (`MedicalDocumentPreviewModal`). Doctors inspect patient records from the `DoctorDashboard` drawer. Storage uses Cloudinary with automatic local disk fallback.
- **Multi-Channel Notifications:** Persistent `user_notifications` feed with slide-over drawer, unread badge, audio chime, browser `Notification` API alerts, Gmail SMTP email (`JavaMailSender`), and Meta WhatsApp Cloud API (`WhatsAppNotificationService`), all with console/audit-log fallbacks when credentials are absent.
- **Admin Analytics & Compliance:** Platform KPI dashboard, CSV data exports (`AdminExportService`), and GDPR/HIPAA user data export and soft-deletion (`ComplianceController`).

---

## Engineering & Resilience Details

| Engineering Concern | Implementation in PulseCare |
| :--- | :--- |
| **Zero-Credential Local Boot** | Redis, Kafka, MinIO S3, Cloudinary, Gmail SMTP, WhatsApp, Razorpay, and LLM providers (Gemini / OpenRouter) all detect missing keys and degrade cleanly to in-memory, local-disk, console-log, test-mode, or deterministic rule-based fallbacks. |
| **Concurrency & Double-Booking Prevention** | `appointment_windows` and doctor queue `claim` operations use JPA `@Lock(PESSIMISTIC_WRITE)` (`FOR UPDATE`) paired with Redis Lua-scripted slot holds so concurrent requests cannot overbook a window or double-claim a patient. |
| **Token Refresh Deduplication** | `apps/frontend/src/services/api.ts` implements single-flight promise deduplication for silent `401` token refreshes, preventing parallel API calls from triggering competing refresh-token rotations. |
| **Booking Draft Persistence** | `services/bookingDraft.ts` persists in-progress booking state per user in `localStorage` for 24 hours while explicitly stripping payment secrets. |
| **Transactional Outbox** | Payment confirmations and receipt dispatches write `OutboxEvent` rows inside the same DB transaction (`OutboxEventService` / `OutboxPublisherService`), decoupling Kafka/SMTP/MinIO S3 delivery from checkout latency. |
| **Clinical AI Guardrails** | `TriageService` enforces a deterministic keyword/vital safety floor so an LLM cannot downgrade emergencies; `ConsultationService` + `graph.py` enforce clinician-first precedence and reject hallucinated vitals not present in inputs. |
| **Additive Schema Evolution** | All 30 JPA entities evolve strictly through 36 additive, idempotent Flyway PostgreSQL scripts (`V1__baseline.sql` through `V33__doctor_slot_active_flag.sql`). |

---

## Tech Stack

| Layer | Technologies & Libraries |
| :--- | :--- |
| **Frontend** | React 19, TypeScript 6, Vite 8, React Router 7, Framer Motion 14, GSAP 3.15, Lucide React, `oxlint` |
| **Backend** | Java 21, Spring Boot 3.3.5, Spring Security 6, JJWT 0.12.6, Spring Data JPA, Flyway, OpenPDF 2.0.3, Razorpay Java SDK 1.4.8, Spring Kafka, Spring Mail, Cloudinary HTTP44, Apache Commons CSV 1.11, Springdoc OpenAPI 2.6.0, Lombok |
| **AI & Chatbot** | Python 3.11, FastAPI, Uvicorn, Pydantic v2, LangChain, LangGraph, `langchain-google-genai`, `langchain-openai` (OpenRouter), `httpx` |
| **Data & Messaging** | PostgreSQL 16, Redis 7 (Lettuce + Lua), H2 (in-memory PostgreSQL mode for tests), MinIO S3 (optional), Apache Kafka (optional) |
| **Testing & QA** | JUnit 5, Spring Security Test, JaCoCo, Vitest, React Testing Library, Playwright, Stryker Mutator, `mutmut`, Apache JMeter |
| **Infrastructure & CI** | Docker & Docker Compose, GitHub Actions (`.github/workflows/ci.yml`), Vercel, Render |

---

## Database Design

Core clinical and authentication tables link via scalar `UUID` foreign keys, while pharmacy commerce entities use JPA `@ManyToOne` / `@OneToMany` associations across 30 entities (`V1`–`V33`).

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "owns"
    users ||--o{ password_reset_tokens : "requests"
    users ||--o| doctors : "clinician_profile"
    users ||--o{ user_notifications : "receives"
    users ||--o{ triage_assessments : "submits"
    users ||--o{ triage_attachments : "uploads"
    users ||--o| pharmacy_carts : "owns"
    users ||--o{ pharmacy_commerce_orders : "places"

    hospitals ||--o{ doctors : "affiliates"
    doctors ||--o{ doctor_schedule_templates : "defines"
    doctors ||--o{ doctor_leaves : "schedules"
    doctors ||--o{ doctor_slots : "generates"
    doctors ||--o{ appointment_windows : "opens"

    doctor_slots ||--o{ appointments : "books"
    appointment_windows ||--o{ appointments : "groups"
    triage_assessments ||--o{ appointments : "informs"
    appointments ||--o| consultation_sessions : "hosts"
    appointments ||--o{ prescriptions : "issues"
    appointments ||--o{ queue_audit_events : "logs"
    appointments ||--o{ early_consultation_invitations : "triggers"

    payment_orders ||--o{ outbox_events : "emits"
    pharmacy_carts ||--o{ pharmacy_cart_items : "contains"
    pharmacy_commerce_orders ||--o{ pharmacy_commerce_order_items : "contains"
    medicine_catalog ||--o{ pharmacy_cart_items : "referenced_by"
```

---

## Repository Structure

```text
Smart_Healthcare_Appointment/
├── .github/workflows/ci.yml       # CI: Backend (JDK 21 + Maven), Frontend (Vite + TS), AI Service (Python 3.11)
├── apps/
│   ├── backend/               # Spring Boot REST API (auth, clinic, notification, pharmacy, payment, Flyway V1–V33)
│   ├── frontend/              # React + TypeScript + Vite SPA
│   ├── ai-service/            # FastAPI + LangGraph microservice (triage, queue advisor, summaries, chatbot)
│   └── chatbot/               # Standalone RAG Chatbot prototype & golden evaluation suite
├── docker/
│   └── docker-compose.yml     # PostgreSQL, Redis, MinIO (optional), Backend, AI Service, Frontend
├── docs/                      # SRS, use cases, sprint & system design diagrams, testing reports & API collections
└── scripts/                   # Helper scripts (config sync)
```

---

## API Reference

Interactive API specs are available at `http://localhost:8080/swagger-ui.html` (Backend) and `http://localhost:8001/docs` (AI Service).

### Spring Boot Backend (`:8080`)

| Domain | Base Path | Key Endpoints |
| :--- | :--- | :--- |
| **Auth & Recovery** | `/api/auth` | `POST /register`, `POST /login`, `POST /refresh`, `POST /logout`, `GET /me`, `POST /password-reset/{request,confirm,otp-request,verify-otp,confirm-otp,instant}` |
| **User & Compliance** | `/api/v1/users`, `/api/v1/compliance` | Patient health profile (`GET`/`PUT /me/profile`), GDPR/HIPAA data export & account deletion |
| **Doctors, Hospitals & Slots** | `/api/v1/doctors`, `/api/v1/hospitals`, `/api/v1/slots` | Directory search, hospital lookup, schedule templates, leaves, slot generation & availability |
| **Appointments & Queue** | `/api/v1/appointments`, `/api/v1/early-invitations` | `POST /`, `GET /me`, `GET /queue`, `GET /queue/active-waiting-room`, `POST /{id}/{check-in,claim,release}`, `PATCH /{id}`, early invitations |
| **Video Consultations** | `/api/v1/consultations` | `GET /appointments/{id}`, `POST /appointments/{id}/{start,signal,end}`, `GET /appointments/{id}/{signals,dialogue}` |
| **Triage & Prescriptions** | `/api/v1/triage`, `/api/v1/prescriptions` | AI triage assessment, prescription CRUD, digital signing, voiding, signed PDF download |
| **Medical Vault & Reviews** | `/api/v1/files`, `/api/v1/reviews` | `POST /upload`, `GET /mine`, `GET /patient/{patientId}`, `GET /{id}/download`, `DELETE /{id}`, doctor reviews |
| **Pharmacy & Payments** | `/api/v1/pharmacy`, `/api/v1/payments` | Medicine catalog, cart, checkout, order tracking, pharmacy tax invoice PDFs, Razorpay orders/verify/refunds, receipt PDFs |
| **Notifications & Admin** | `/api/v1/notifications`, `/api/v1/admin` | Notification feed & read state, doctor approval/suspension, platform analytics & CSV export |

### FastAPI AI Service (`:8001`)

| Endpoint | Purpose |
| :--- | :--- |
| `GET /health` | Reports active LLM provider (`google` / `openrouter` / `none`) and model status |
| `POST /triage-assess` | Pre-visit symptom urgency classification, specialty routing, and red-flag detection |
| `POST /summarize-consultation` | 5-node LangGraph transcript cleaning, condensation, clinical synthesis, and vitals guardrails |
| `POST /summarize-patient-history` | Pre-visit clinical brief synthesized from patient history and intake questionnaires |
| `POST /queue-advisor` | Advisory prioritization of the clinician's active waiting room |
| `POST /chatbot/message`, `POST /chatbot/stream` | Live-DB-backed conversational assistant with SSE streaming and feedback logging |

---

## Quick Start

### Prerequisites
- **Docker & Docker Compose**
- **JDK 21** (`java -version`)
- **Node.js 20+** & **npm** (`node -v`) *(required by Vite 8 / Rolldown)*
- **Python 3.11+** (`python3 --version`)

### Option A: Docker Compose Full Stack (Recommended)
```bash
docker compose -f docker/docker-compose.yml --profile full up -d --build
```

### Option C — Manual service-by-service setup

1. **Start PostgreSQL (`:5434`) & Redis (`:6379`):**
   ```bash
   docker compose up -d postgres redis
   ```
2. **Start the AI Service (`:8001`):**
   ```bash
   cd apps/ai-service
   python3 -m venv venv && source venv/bin/activate   # Windows: py -m venv venv; .\venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   uvicorn main:app --host 0.0.0.0 --port 8001 --reload
   ```
3. **Start the Spring Boot Backend (`:8080`):**
   ```bash
   cd apps/backend
   ./mvnw spring-boot:run   # Windows: .\mvnw.cmd spring-boot:run
   ```
4. **Start the React Frontend (`:5173`):**
   ```bash
   cd apps/frontend
   npm install
   npm run dev
   ```

---

Refer to `apps/backend/.env.example` and `apps/ai-service/.env.example` for complete templates.

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `DB_URL` / `DB_USER` / `DB_PASS` | `localhost:5434/healthcare` | PostgreSQL connection |
| `REDIS_HOST` / `REDIS_PORT` | `localhost` / `6379` | Redis slot holds and WebRTC signaling |
| `AI_SERVICE_URL` | `http://localhost:8001` | Backend target URL for `ai-service` |
| `GOOGLE_API_KEY` / `OPENROUTER_API_KEY` | *(blank)* | Optional LLM key for `ai-service` (deterministic fallback when blank) |
| `MAIL_USERNAME` / `MAIL_PASSWORD` | *(blank)* | Gmail SMTP credentials (console fallback when blank) |
| `INSTANT_PASSWORD_RESET_ENABLED` | `true` | Enables/disables `/api/auth/password-reset/instant` |
| `BOOKING_REQUIRE_PAID_ORDER` | `true` (`false` in `test`) | Enforces paid Razorpay order gate before booking |

**Seeded Demo Accounts (`ClinicSeedRunner`):**

| Role | Email | Password |
| :--- | :--- | :--- |
| **Admin** | `admin@pulsecare.local` | `admin#1234` |
| **Pharmacist** | `pharmacist@pulsecare.local` | `pharma#1234` |
| **Doctor** | Any seeded doctor email (printed in backend startup logs) | `Password123!` |
| **Patient** | Self-register at `/signup` | Must satisfy strong password rules |

</details>

---

## Testing & Quality Assurance

GitHub Actions (`.github/workflows/ci.yml`) validates the Backend, Frontend, and AI Service on every push and pull request targeting `main_v2` or `main`.

| Layer | Command | Verification Scope |
| :--- | :--- | :--- |
| **Backend** | `cd apps/backend && ./mvnw test` | JUnit 5 unit & integration suites (H2 PostgreSQL-mode) + JaCoCo coverage |
| **Frontend Build & Lint** | `cd apps/frontend && npx tsc -b && npm run lint && npm run build` | Strict TypeScript compilation, `oxlint`, and Vite production bundle |
| **Frontend Test Suites** | `cd apps/frontend && npm test && npm run test:ui` | Utility tests, Vitest + Testing Library UI tests, Playwright E2E (`test:e2e`), Stryker mutation (`test:mutation`) |
| **AI Service** | `cd apps/ai-service && python3 -m compileall -q . && python3 -c "import main; assert main.app is not None"` | Byte-compilation, FastAPI import smoke test, and `unittest` / `pytest` suites |
| **RAG Chatbot** | `cd apps/chatbot && pytest` | Chatbot API, hybrid retriever, memory, and `mutmut` mutation testing |

---

## Documentation

Full software engineering deliverables, architecture diagrams, and verification reports are maintained in [`docs/`](docs/README.md):

- **Requirements & Planning:** [SRS (`docs/requirements.md`)](docs/requirements.md) · [Use Cases](docs/use-cases.md) · [User Stories](docs/user-stories.md) · [Sprint Details](docs/sprint-details.md)
- **Architecture & Design:** [System Design](docs/system-design.md) · [Object Design](docs/object-design.md) · [Design Document](docs/design-document.md) · [UI/UX & Wireframes](docs/ui-ux/ui-ux-and-wireframes.md)
- **Test & Quality Reports:** [Unit Testing](docs/testing/unit-test-report.md) · [White-Box Testing](docs/testing/white-box-test-report.md) · [Mutation Testing](docs/testing/mutation-test-report.md) · [System Testing](docs/testing/system-test-cases.md) · [GUI Testing](docs/testing/gui-test-cases.md) · [JMeter Load Report](docs/testing/jmeter-load-test-report.md) · [NFR Report](docs/testing/nfr-test-report.md)

---

## Engineering Conventions

- **Database Migrations:** Versioned strictly with Flyway (`V1`–`V33` under `apps/backend/src/main/resources/db/migration/`). Never reuse an existing version number.
- **Branches:** `feat/<area>-<desc>`, `fix/<area>-<desc>`
- **Commits:** Conventional Commits (e.g., `feat(auth): add Email OTP and Instant Reset flows`)
- **Pull Requests:** Ensure all CI checks (`Backend`, `Frontend`, `AI service`) pass before merging.

---

## 🚀 Deployment

PulseCare is a three-tier app (frontend · backend · ai-service) backed by Postgres + Redis. The combination of hosts below runs the whole stack on **permanent free tiers**:

| Tier | Recommended host | Why |
| :--- | :--- | :--- |
| **Frontend** (static SPA) | [Vercel](https://vercel.com/) or [Netlify](https://www.netlify.com/) | Permanent free, global CDN, instant preview deployments. |
| **Backend** (Spring Boot) | [Fly.io](https://fly.io/) or [Koyeb](https://www.koyeb.com/) | Permanent free container with ≥256 MB RAM, no cold-sleep on Koyeb nano. |
| **Postgres** | [Neon](https://neon.tech/) | Permanent free 0.5 GB, serverless, supports Flyway. |
| **Redis** | [Upstash](https://upstash.com/) | Permanent free 10 000 commands/day, REST + serverless. |
| **AI service** (FastAPI) | Same backend host, or [Render](https://render.com/) free web service | Deterministic fallback keeps it optional. |

Before deploying, set these environment variables on the backend host:

```
DB_URL=jdbc:postgresql://<neon-endpoint>/<db>?sslmode=require
DB_USERNAME=...
DB_PASSWORD=...
REDIS_URL=rediss://default:<token>@<upstash-endpoint>:6379
JWT_SECRET=<64+ random chars>
RAZORPAY_KEY_ID=...
RAZORPAY_KEY_SECRET=...
AI_SERVICE_URL=https://<ai-service-host>
```

And on the frontend host:

```
VITE_API_URL=https://<backend-host>
VITE_ENABLE_SANDBOX_UI=false        # keep false in production
```

---

## 👤 Author

Forked, polished, and extended by **Hari Patel** ([@haripatel123](https://github.com/haripatel123)) as the ongoing post-course iteration of the IT314 group project. Original coursework delivered by **DA-IICT Group 6** — see [docs/contribution/contribution.md](docs/contribution/contribution.md) for the per-member breakdown.

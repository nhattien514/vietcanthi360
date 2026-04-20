# Hướng dẫn sử dụng dự án Medplum - Hệ thống Kiểm soát Cận thị

## Mục lục

1. [Tổng quan hệ thống](#1-tổng-quan-hệ-thống)
2. [Cài đặt và khởi chạy](#2-cài-đặt-và-khởi-chạy)
3. [Tài khoản và phân quyền](#3-tài-khoản-và-phân-quyền)
4. [Medplum Admin App (Port 3001)](#4-medplum-admin-app-port-3001)
5. [Medplum Provider App (Port 3002)](#5-medplum-provider-app-port-3002)
6. [AI Spaces - Chatbot AI](#6-ai-spaces---chatbot-ai)
7. [FHIR Resources quan trọng](#7-fhir-resources-quan-trọng)
8. [API Endpoints](#8-api-endpoints)
9. [Deploy lên Railway](#9-deploy-lên-railway)
10. [Xử lý sự cố](#10-xử-lý-sự-cố)

---

## 1. Tổng quan hệ thống

Medplum là nền tảng y tế mã nguồn mở tuân chuẩn FHIR R4, được cấu hình cho dự án **kiểm soát cận thị trẻ em**.

### Kiến trúc

```
┌─────────────────┐  ┌──────────────────┐  ┌─────────────────┐
│  Admin App      │  │  Provider App    │  │  Medplum Server │
│  (Port 3001)    │  │  (Port 3002)     │  │  (Port 8103)    │
│  Quản trị hệ    │  │  Giao diện bác   │  │  FHIR API       │
│  thống          │  │  sĩ              │  │  Backend         │
└────────┬────────┘  └────────┬─────────┘  └────────┬────────┘
         │                    │                      │
         └────────────────────┴──────────────────────┘
                              │
              ┌───────────────┴───────────────┐
              │                               │
       ┌──────┴──────┐              ┌─────────┴────────┐
       │ PostgreSQL  │              │     Redis        │
       │ (Port 5432) │              │   (Port 6379)    │
       └─────────────┘              └──────────────────┘
```

### Công nghệ sử dụng

| Thành phần | Công nghệ |
|-----------|-----------|
| Backend | Node.js, Express, TypeScript |
| Frontend Admin | React, Mantine UI |
| Frontend Provider | React, Mantine UI, React Router |
| Database | PostgreSQL 16 |
| Cache | Redis 7 |
| Build | Turbo (monorepo), Vite |
| Chuẩn dữ liệu | HL7 FHIR R4 |
| AI | Google Gemini / Gemma (qua OpenAI-compatible API) |

---

## 2. Cài đặt và khởi chạy

### Yêu cầu hệ thống

- **Node.js**: `^22.18.0` hoặc `>=24.2.0`
- **npm**: `10.9.8+`
- **Docker Desktop**: để chạy PostgreSQL + Redis

### Bước 1: Khởi động Database

```bash
# Tạo container PostgreSQL
docker run -d \
  --name medplum-postgres \
  -e POSTGRES_USER=medplum \
  -e POSTGRES_PASSWORD=medplum \
  -v "d:/medplum-main/postgres/postgres.conf:/usr/local/etc/postgres/postgres.conf" \
  -v "d:/medplum-main/postgres/:/docker-entrypoint-initdb.d/" \
  -p 5432:5432 \
  --restart unless-stopped \
  postgres:16 \
  postgres -c config_file=/usr/local/etc/postgres/postgres.conf

# Tạo container Redis
docker run -d \
  --name medplum-redis \
  -p 6379:6379 \
  --restart unless-stopped \
  redis:7 \
  redis-server --requirepass medplum
```

### Bước 2: Cài đặt dependencies

```bash
cd d:/medplum-main
npm install
```

### Bước 3: Build

```bash
# Build nhanh (chỉ server + app)
npm run build:fast

# Build tất cả
npm run build
```

### Bước 4: Khởi chạy

```bash
# Server API (port 8103)
cd packages/server
npx tsx --import ./src/otel/instrumentation.ts src/index.ts

# Admin App (port 3001) - terminal khác
cd packages/app
npx vite --port 3001

# Provider App (port 3002) - terminal khác
cd examples/medplum-provider
npx vite --port 3002
```

### Kiểm tra health

```bash
curl http://localhost:8103/healthcheck
# {"ok":true,"version":"5.1.8","postgres":true,"redis":true}
```

### Thông tin kết nối Database

| Thuộc tính | Giá trị |
|-----------|---------|
| Host | `localhost` |
| Port | `5432` |
| Database | `medplum` |
| Username | `medplum` |
| Password | `medplum` |
| Connection string | `postgresql://medplum:medplum@localhost:5432/medplum` |

---

## 3. Tài khoản và phân quyền

### Tài khoản mặc định

| Vai trò | Email | Password | Quyền |
|---------|-------|----------|-------|
| Super Admin | `admin@example.com` | `medplum_admin` | Toàn quyền hệ thống |
| Project Admin | `admin@admin.com` | `admin123` | Quản trị project |
| Practitioner | `nhattien514@gmail.com` | `Bindaica123@` | Bác sĩ/Nhân viên y tế |

### Phân quyền

- **Super Admin**: Quản lý tất cả projects, users, cấu hình hệ thống
- **Project Admin**: Quản lý users, bots, secrets, access policies trong project
- **Practitioner**: Sử dụng Provider App, xem/tạo bệnh nhân, lịch khám, kê đơn

### Tạo tài khoản mới qua API

```bash
# Login lấy token
LOGIN=$(curl -s -X POST http://localhost:8103/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"medplum_admin","scope":"openid","codeChallenge":"xyz","codeChallengeMethod":"plain"}')

CODE=$(echo $LOGIN | node -e "const c=[];process.stdin.on('data',d=>c.push(d));process.stdin.on('end',()=>console.log(JSON.parse(c.join('')).code))")

TOKEN=$(curl -s -X POST http://localhost:8103/oauth2/token \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=authorization_code&code=$CODE&code_verifier=xyz" \
  | node -e "const c=[];process.stdin.on('data',d=>c.push(d));process.stdin.on('end',()=>console.log(JSON.parse(c.join('')).access_token))")

# Invite user
curl -X POST "http://localhost:8103/admin/projects/{PROJECT_ID}/invite" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{
    "resourceType": "Practitioner",
    "firstName": "Tên",
    "lastName": "Họ",
    "email": "email@example.com",
    "password": "password123",
    "admin": false,
    "sendEmail": false
  }'
```

---

## 4. Medplum Admin App (Port 3001)

**URL**: http://localhost:3001

Dùng để quản trị hệ thống, quản lý FHIR resources, cấu hình project.

### Menu chính

| Menu | URL | Mô tả |
|------|-----|-------|
| Patient | `/Patient` | Quản lý bệnh nhân |
| Practitioner | `/Practitioner` | Quản lý bác sĩ |
| Organization | `/Organization` | Quản lý tổ chức |
| ServiceRequest | `/ServiceRequest` | Yêu cầu dịch vụ |
| DiagnosticReport | `/DiagnosticReport` | Báo cáo chẩn đoán |
| Questionnaire | `/Questionnaire` | Biểu mẫu khảo sát |

### Quản trị Project

| Tab | URL | Mô tả |
|-----|-----|-------|
| Details | `/admin/project` | Thông tin project |
| Users | `/admin/users` | Quản lý người dùng |
| Clients | `/admin/clients` | Quản lý OAuth clients |
| Bots | `/admin/bots` | Quản lý Bots |
| Secrets | `/admin/secrets` | API keys, secrets |
| Sites | `/admin/sites` | Cấu hình sites |

### Truy cập FHIR Resources

Gõ tên resource type vào ô **"Resource Type"** ở sidebar để truy cập bất kỳ resource nào:

- `PlanDefinition` - Care Templates (mẫu kế hoạch khám)
- `ValueSet` - Bộ mã (loại khám, mã bệnh...)
- `StructureDefinition` - Profiles
- `Bot` - AI Bots
- `Communication` - Tin nhắn, prompts
- `Observation` - Kết quả đo lường
- `Condition` - Chẩn đoán
- `MedicationRequest` - Đơn thuốc
- `CarePlan` - Kế hoạch điều trị

---

## 5. Medplum Provider App (Port 3002)

**URL**: http://localhost:3002

Giao diện chính cho bác sĩ/nhân viên y tế, chuyên dụng cho kiểm soát cận thị.

### Navigation chính

| Menu | Mô tả |
|------|-------|
| **Spaces** | Chat AI - hỏi đáp về dữ liệu bệnh nhân |
| **Patients** | Danh sách và quản lý bệnh nhân |
| **Schedule** | Lịch khám và đặt lịch |
| **Messages** | Nhắn tin với bệnh nhân |
| **Tasks** | Quản lý công việc |
| **Faxes** | Quản lý fax |
| **Get Started** | Hướng dẫn bắt đầu |

### 5.1 Quản lý bệnh nhân

**URL**: `/Patient`

- Xem danh sách bệnh nhân, tìm kiếm theo tên
- Click vào bệnh nhân để xem chi tiết

**Tạo bệnh nhân mới**: Click **"New"** → điền thông tin theo US Core Patient profile

#### Tabs bệnh nhân (khi xem chi tiết)

| Tab | Mô tả |
|-----|-------|
| Timeline | Dòng thời gian hoạt động |
| Edit | Sửa thông tin demographics |
| Communication | Tin nhắn với bệnh nhân |
| Task | Công việc liên quan |
| ServiceRequest | Yêu cầu xét nghiệm/khám |
| MedicationRequest | Đơn thuốc |
| Coverage | Bảo hiểm |
| Export | Xuất dữ liệu bệnh nhân |

### 5.2 Lịch khám (Schedule)

**URL**: `/Calendar/Schedule`

- Xem lịch theo ngày/tuần/tháng
- Click vào slot trống → **Create Visit**

#### Tạo Visit mới

| Trường | Mô tả | Nguồn dữ liệu |
|--------|-------|---------------|
| Practitioner | Bác sĩ khám | Tự động (user đang đăng nhập) |
| Patient | Bệnh nhân | Tìm kiếm từ hệ thống |
| Start/End Time | Thời gian khám | Chọn từ calendar |
| **Class** | Loại khám | ValueSet `v3-ActEncounterCode` |
| **Care Template** | Mẫu kế hoạch | PlanDefinition resources |

#### Giá trị Class (loại khám)

| Code | Mô tả |
|------|-------|
| AMB | Ambulatory - Ngoại trú |
| IMP | Inpatient - Nội trú |
| EMER | Emergency - Cấp cứu |
| VR | Virtual - Trực tuyến |
| HH | Home Health - Khám tại nhà |

#### Care Templates có sẵn

| Template | Mô tả |
|----------|-------|
| Khám sàng lọc cận thị | Sàng lọc trẻ 6-10 tuổi |
| Tái khám kiểm soát cận thị | Theo dõi Atropine/Ortho-K/DIMS |
| Khám lắp kính Ortho-K | Quy trình lắp kính Ortho-K |
| Khám mắt tổng quát trẻ em | Khám toàn diện |
| Khởi đầu điều trị Atropine | Tư vấn + bắt đầu Atropine |

**Thêm Care Template mới**: Vào Admin App → gõ `PlanDefinition` ở Resource Type → New

### 5.3 Encounter (Lượt khám)

Sau khi tạo Visit, hệ thống tạo Encounter. Bác sĩ có thể:

- Ghi nhận triệu chứng, chẩn đoán
- Tạo đơn thuốc (MedicationRequest)
- Yêu cầu xét nghiệm (ServiceRequest)
- Ghi nhận kết quả đo (Observation)
- Áp dụng Care Template bổ sung

### 5.4 Messages

**URL**: `/Communication?status=in-progress`

- Nhắn tin với bệnh nhân
- Theo dõi tin nhắn chưa đọc

### 5.5 Tasks

**URL**: `/Task`

- Quản lý công việc được giao
- Lọc theo trạng thái: requested, ready, received, accepted, in-progress, draft
- Gán task cho Practitioner khác

---

## 6. AI Spaces - Chatbot AI

**URL**: `/Spaces/Communication` (trong Provider App)

### Yêu cầu

- Project features phải bật: `bots`, `ai`
- Project secret: `GEMINI_API_KEY` (Google AI API key)
- 4 Bots đã deploy: Translator, Summary, Summary SSE, Component Generator SSE

### Cách sử dụng

1. Vào menu **Spaces** trên Provider App
2. Chọn model AI (mặc định: Gemma 4 31B)
3. Gõ câu hỏi bằng tiếng Việt hoặc tiếng Anh

### Models có sẵn

| Model | Mô tả |
|-------|-------|
| Gemma 4 31B | Mạnh nhất, hỗ trợ tool calling |
| Gemma 4 26B | Nhẹ hơn, nhanh hơn |
| Gemini 2.0 Flash | Nhanh nhất (cần quota Gemini) |

### Ví dụ câu hỏi

```
- "Tìm bệnh nhân Hoàng An"
- "Hiển thị danh sách bệnh nhân cận thị"
- "Show observations for patient Lê Hoàng An"
- "Tạo lịch hẹn cho bệnh nhân Ngọc Mai ngày 20/05"
- "Thống kê bệnh nhân theo mức độ cận thị"
```

### Pipeline xử lý

```
User hỏi → Translator Bot → FHIR API calls → Medplum Server
                                                    │
                                              FHIR Response
                                                    │
                                    Summary Bot → Tóm tắt text
                                    Visualizer Bot → Biểu đồ (nếu cần)
```

### Cấu hình AI

Thêm/thay đổi API key:
1. Vào Admin App → gõ `Project` ở Resource Type
2. Mở project → Edit
3. Tìm `secret` → thêm `GEMINI_API_KEY` với giá trị là API key

Hoặc qua API:
```bash
# Cập nhật project secret
curl -X PUT "http://localhost:8103/fhir/R4/Project/{PROJECT_ID}" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    ...project_data...,
    "secret": [{"name": "GEMINI_API_KEY", "valueString": "your-key"}]
  }'
```

---

## 7. FHIR Resources quan trọng

### Dữ liệu cận thị đã seed

| Resource | Số lượng | Mô tả |
|----------|---------|-------|
| Organization | 1 | PK Kiểm soát Cận thị Sáng Mắt |
| Practitioner | 2 | BS. Nguyễn Văn Minh, BS. Trần Thị Lan |
| Patient | 5 | Trẻ em 8-14 tuổi |
| Condition | 5 | Chẩn đoán cận thị (nhẹ → nặng) |
| Observation | 9 | Thị lực, khúc xạ, trục nhãn cầu |
| MedicationRequest | 2 | Atropine 0.01% và 0.05% |
| CarePlan | 2 | Phác đồ điều trị |
| ServiceRequest | 2 | Đo trục nhãn cầu, Soi đáy mắt |
| Appointment | 3 | Lịch tái khám |
| Encounter | 4 | Lượt khám |

### Bệnh nhân mẫu

| Tên | Tuổi | Mức độ | Điều trị |
|-----|------|--------|----------|
| Lê Hoàng An | 11 | Trung bình (-3.50D) | Atropine 0.01% + DIMS |
| Phạm Ngọc Mai | 13 | Nặng (-6.00D) | Atropine 0.05% + Ortho-K |
| Võ Minh Khoa | 10 | Nhẹ (-1.25D) | Theo dõi |
| Đặng Khánh Linh | 12 | Trung bình (-4.00D) | Atropine 0.01% + DIMS |
| Bùi Quang Đức | 14 | Rất nặng (-7.50D) | Atropine 0.05% + Ortho-K |

### Profiles đã cài đặt (US Core)

- us-core-patient
- us-core-race / us-core-ethnicity / us-core-birthsex
- us-core-implantable-device
- us-core-blood-pressure
- us-core-medicationrequest

---

## 8. API Endpoints

### Authentication

```bash
# Login
POST /auth/login
Body: {"email":"...","password":"...","scope":"openid","codeChallenge":"xyz","codeChallengeMethod":"plain"}

# Get token
POST /oauth2/token
Body: grant_type=authorization_code&code={CODE}&code_verifier=xyz

# Healthcheck
GET /healthcheck
```

### FHIR R4 API

Base URL: `http://localhost:8103/fhir/R4`

```bash
# Tìm bệnh nhân
GET /fhir/R4/Patient?name=An

# Tạo bệnh nhân
POST /fhir/R4/Patient
Body: {"resourceType":"Patient","name":[{"family":"Nguyễn","given":["Văn","A"]}],...}

# Xem bệnh nhân
GET /fhir/R4/Patient/{id}

# Cập nhật
PUT /fhir/R4/Patient/{id}
Body: {full resource}

# Xóa
DELETE /fhir/R4/Patient/{id}

# Tìm observations của bệnh nhân
GET /fhir/R4/Observation?subject=Patient/{id}

# Tìm conditions
GET /fhir/R4/Condition?subject=Patient/{id}

# Tạo đơn thuốc
POST /fhir/R4/MedicationRequest
Body: {"resourceType":"MedicationRequest","subject":{"reference":"Patient/{id}"},...}

# Bundle transaction (tạo nhiều resources cùng lúc)
POST /fhir/R4
Body: {"resourceType":"Bundle","type":"transaction","entry":[...]}
```

### AI Endpoint

```bash
# Gọi AI
POST /fhir/R4/$ai
Headers: Authorization: Bearer {token}
Body: {
  "resourceType": "Parameters",
  "parameter": [
    {"name": "messages", "valueString": "[{\"role\":\"user\",\"content\":\"Find patients\"}]"},
    {"name": "model", "valueString": "gemma-4-31b-it"}
  ]
}
```

### Bot Execution

```bash
# Chạy bot theo identifier
POST /fhir/R4/Bot/$execute?identifier={system}|{value}
Body: {"resourceType":"Parameters","parameter":[...]}
```

---

## 9. Deploy lên Railway

### Cấu trúc deploy (3 services)

| Service | Config |
|---------|--------|
| PostgreSQL | Railway Database plugin |
| Backend (Server) | Root: `/packages/server`, Dockerfile |
| Frontend (Provider) | Root: `/examples/medplum-provider`, Dockerfile |

### Environment Variables

**Server**:
- `PORT`: 8103
- `DATABASE_URL`: `${{Postgres.DATABASE_URL}}`

**Provider App**:
- `NEXT_PUBLIC_API_URL` hoặc `VITE_MEDPLUM_BASE_URL`: URL của server service

### Bước deploy

1. Push code lên GitHub
2. Railway → New Project → GitHub Repo
3. Thêm PostgreSQL database
4. Tạo service cho server (root: `/packages/server`)
5. Tạo service cho frontend (root: `/examples/medplum-provider`)
6. Set environment variables
7. Generate domains

---

## 10. Xử lý sự cố

### Server không khởi động

```bash
# Kiểm tra PostgreSQL
docker ps --filter "name=medplum-postgres"

# Kiểm tra Redis
docker ps --filter "name=medplum-redis"

# Kiểm tra logs
docker logs medplum-postgres
docker logs medplum-redis
```

### Lỗi "Statement timeout" lần đầu khởi chạy

Tăng timeout trong `postgres/postgres.conf`:
```
statement_timeout = 300000
```
Restart PostgreSQL, chạy server, sau đó đổi lại `60000`.

### Lỗi "StructureDefinition profile not found"

Upload US Core profiles:
```bash
# Profiles nằm tại:
# packages/definitions/src/fhir/r4/testing/uscore-v5.0.1-structuredefinitions.json

# Upload qua FHIR API
POST /fhir/R4/StructureDefinition
Body: {nội dung StructureDefinition}
```

### Lỗi "No executable code" (Bots)

Bot cần `executableCode` trỏ tới Binary resource:
1. Build bot code: `cd examples/medplum-demo-bots && npm run build`
2. Upload code dưới dạng Binary: `POST /fhir/R4/Binary` (Content-Type: application/javascript)
3. Cập nhật Bot: `PUT /fhir/R4/Bot/{id}` với `executableCode.url = "Binary/{binary-id}"`

### AI Spaces không hoạt động

Checklist:
- [ ] Project features có `bots` và `ai`
- [ ] Secret `GEMINI_API_KEY` đã set
- [ ] 4 Bots đã deploy (có executableCode)
- [ ] 3 Communication system prompts đã tạo
- [ ] API key còn quota

### Port bị chiếm

```bash
# Tìm process
netstat -ano | grep ":{PORT}.*LISTENING"

# Kill process
taskkill /F /PID {PID}
```

---

## Phụ lục: Cấu trúc thư mục chính

```
medplum-main/
├── packages/
│   ├── server/              # Backend API (Express + FHIR)
│   │   ├── medplum.config.json  # Cấu hình server
│   │   └── src/
│   │       ├── fhir/operations/ai.ts  # AI endpoint (đã sửa hỗ trợ Gemini)
│   │       └── bots/        # Bot execution engine
│   ├── app/                 # Admin App (React)
│   ├── core/                # SDK dùng chung
│   ├── react/               # React components
│   └── fhirtypes/           # FHIR TypeScript types
├── examples/
│   ├── medplum-provider/    # Provider App (React)
│   │   └── src/
│   │       ├── pages/spaces/ChatInput.tsx  # AI model selector
│   │       └── pages/resource/utils.ts     # Profile URLs
│   └── medplum-demo-bots/   # Bot source code
│       └── src/spaces-bots/ # AI Spaces bots
├── postgres/
│   └── postgres.conf        # PostgreSQL config
├── docker-compose.yml       # Docker services
└── GUIDE.md                 # File này
```

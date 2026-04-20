# Quy trình sử dụng Medplum Provider - Từ cài đặt đến khám bệnh

## Mục lục

- [Giai đoạn 1: Cài đặt hệ thống](#giai-đoạn-1-cài-đặt-hệ-thống)
- [Giai đoạn 2: Cấu hình dữ liệu nền tảng](#giai-đoạn-2-cấu-hình-dữ-liệu-nền-tảng)
- [Giai đoạn 3: Đăng ký bệnh nhân](#giai-đoạn-3-đăng-ký-bệnh-nhân)
- [Giai đoạn 4: Đặt lịch khám](#giai-đoạn-4-đặt-lịch-khám)
- [Giai đoạn 5: Tạo lượt khám (Visit)](#giai-đoạn-5-tạo-lượt-khám-visit)
- [Giai đoạn 6: Thực hiện khám bệnh](#giai-đoạn-6-thực-hiện-khám-bệnh)
- [Giai đoạn 7: Ký và khóa hồ sơ](#giai-đoạn-7-ký-và-khóa-hồ-sơ)
- [Giai đoạn 8: Thanh toán và xuất hồ sơ](#giai-đoạn-8-thanh-toán-và-xuất-hồ-sơ)
- [Phụ lục: Sơ đồ tổng quan](#phụ-lục-sơ-đồ-tổng-quan)

---

## Giai đoạn 1: Cài đặt hệ thống

### 1.1 Khởi động hạ tầng

```bash
# 1. Chạy PostgreSQL
docker run -d --name medplum-postgres \
  -e POSTGRES_USER=medplum -e POSTGRES_PASSWORD=medplum \
  -p 5432:5432 --restart unless-stopped postgres:16

# 2. Chạy Redis
docker run -d --name medplum-redis \
  -p 6379:6379 --restart unless-stopped redis:7 \
  redis-server --requirepass medplum
```

### 1.2 Khởi động ứng dụng

```bash
cd medplum-main

# Cài đặt & build
npm install
npm run build:fast

# Terminal 1: Server API (port 8103)
cd packages/server
npx tsx --import ./src/otel/instrumentation.ts src/index.ts

# Terminal 2: Admin App (port 3001)
cd packages/app && npx vite --port 3001

# Terminal 3: Provider App (port 3002)
cd examples/medplum-provider && npx vite --port 3002
```

### 1.3 Xác nhận hệ thống hoạt động

| Service | URL | Kiểm tra |
|---------|-----|----------|
| Server API | http://localhost:8103/healthcheck | `"ok": true` |
| Admin App | http://localhost:3001 | Trang đăng nhập |
| Provider App | http://localhost:3002 | Trang đăng nhập |

---

## Giai đoạn 2: Cấu hình dữ liệu nền tảng

> Thực hiện trên **Admin App** (http://localhost:3001), đăng nhập `admin@example.com` / `medplum_admin`

### 2.1 Bật tính năng Project

Vào `Project` (gõ ở ô Resource Type) → mở project → Edit:

```json
{
  "features": ["bots", "ai", "email", "cron", "graphql-introspection"]
}
```

### 2.2 Tạo Organization (Phòng khám)

Vào `Organization` → New:

| Trường | Giá trị ví dụ |
|--------|--------------|
| Name | Phòng khám Kiểm soát Cận thị Sáng Mắt |
| Phone | 028-3822-5566 |
| Address | 123 Nguyễn Du, Q.1, TP.HCM |

### 2.3 Tạo Practitioner (Bác sĩ)

Vào `Practitioner` → New:

| Trường | Giá trị ví dụ |
|--------|--------------|
| Name | BS. Nguyễn Văn Minh |
| Gender | male |
| Qualification | Bác sĩ Nhãn khoa |

Sau đó vào **Admin** → **Users** → **Invite** để tạo tài khoản đăng nhập cho bác sĩ.

### 2.4 Tạo ValueSet cho loại khám (Class)

Gõ `ValueSet` ở Resource Type → New → chuyển sang tab JSON → paste:

```json
{
  "resourceType": "ValueSet",
  "url": "http://terminology.hl7.org/ValueSet/v3-ActEncounterCode",
  "name": "ActEncounterCode",
  "status": "active",
  "compose": {
    "include": [{
      "system": "http://terminology.hl7.org/CodeSystem/v3-ActCode",
      "concept": [
        {"code": "AMB", "display": "Ngoại trú"},
        {"code": "IMP", "display": "Nội trú"},
        {"code": "EMER", "display": "Cấp cứu"},
        {"code": "VR", "display": "Khám trực tuyến"},
        {"code": "HH", "display": "Khám tại nhà"}
      ]
    }]
  }
}
```

### 2.5 Tạo PlanDefinition (Mẫu kế hoạch khám / Care Template)

Gõ `PlanDefinition` ở Resource Type → New → tab JSON → paste:

```json
{
  "resourceType": "PlanDefinition",
  "status": "active",
  "title": "Khám sàng lọc cận thị",
  "description": "Quy trình khám sàng lọc cận thị trẻ em 6-10 tuổi",
  "action": [
    {"title": "Đo thị lực", "description": "VA không kính và có kính"},
    {"title": "Khúc xạ tự động", "description": "Autorefractor / Cycloplegic refraction"},
    {"title": "Đo trục nhãn cầu", "description": "IOL Master - đo axial length"},
    {"title": "Tư vấn kết quả", "description": "Đánh giá nguy cơ, tư vấn vệ sinh thị giác"}
  ]
}
```

Tạo thêm các mẫu khác tùy nhu cầu:
- Tái khám kiểm soát cận thị
- Khám lắp kính Ortho-K
- Khám mắt tổng quát trẻ em
- Khởi đầu điều trị Atropine

### 2.6 Upload US Core Profiles (nếu chưa có)

Gõ `StructureDefinition` → kiểm tra đã có `us-core-patient` chưa. Nếu chưa:

File profile nằm tại: `packages/definitions/src/fhir/r4/testing/uscore-v5.0.1-structuredefinitions.json`

Upload từng profile qua: `StructureDefinition` → New → paste JSON

### 2.7 Cấu hình AI (tùy chọn)

Thêm secret `GEMINI_API_KEY` vào Project (qua API hoặc Admin → gõ `Project` → Edit → thêm vào `secret`).

---

## Giai đoạn 3: Đăng ký bệnh nhân

> Chuyển sang **Provider App** (http://localhost:3002), đăng nhập bằng tài khoản bác sĩ

### 3.1 Tạo bệnh nhân mới

**Cách 1**: Sidebar → **Patients** → nút **New**

Điền thông tin theo US Core Patient profile:

| Trường | Bắt buộc | Ví dụ |
|--------|----------|-------|
| Name (family) | Co | Lê |
| Name (given) | Có | Hoàng An |
| Gender | Có | male |
| Birth Date | Có | 2015-03-12 |
| Phone | Không | 0903-111-222 |
| Address | Không | 45 Lê Lợi, Q.3, HCM |

**Cách 2**: Sidebar → **New Patient** (onboarding form)

### 3.2 Xem thông tin bệnh nhân

Click vào tên bệnh nhân trong danh sách → hiện trang chi tiết với các tab:

| Tab | Nội dung |
|-----|---------|
| **Timeline** | Dòng thời gian: lượt khám, đơn thuốc, xét nghiệm |
| **Edit** | Sửa thông tin cá nhân |
| **Communication** | Tin nhắn với bệnh nhân/phụ huynh |
| **Task** | Công việc liên quan đến bệnh nhân |
| **ServiceRequest** | Yêu cầu xét nghiệm, đo lường |
| **MedicationRequest** | Đơn thuốc |
| **Coverage** | Thông tin bảo hiểm |
| **Export** | Xuất dữ liệu bệnh nhân |

---

## Giai đoạn 4: Đặt lịch khám

### 4.1 Mở lịch

Sidebar → **Schedule** → hiện calendar view

### 4.2 Chọn thời gian

- Chuyển xem theo **Ngày / Tuần / Tháng**
- Click vào **slot trống** trên calendar
- Popup **"New Calendar Event"** hiện ra

---

## Giai đoạn 5: Tạo lượt khám (Visit)

### 5.1 Điền thông tin Visit

| Trường | Cách điền |
|--------|-----------|
| **Practitioner** | Tự động (bác sĩ đang đăng nhập) |
| **Patient** | Gõ tên bệnh nhân → chọn từ dropdown |
| **Start Time** | Tự động từ slot đã chọn, có thể sửa |
| **End Time** | Tự động, có thể sửa |
| **Class** | Chọn loại khám: AMB (Ngoại trú), VR (Trực tuyến)... |
| **Care Template** | Chọn mẫu kế hoạch khám |

### 5.2 Click "Create Visit"

Hệ thống tự động tạo chuỗi resources:

```
Create Visit
    │
    ├── 1. Appointment (status: booked)
    │       Đặt lịch hẹn, khóa slot trên calendar
    │
    ├── 2. Encounter (status: planned)
    │       Lượt khám, liên kết patient + practitioner
    │
    ├── 3. ClinicalImpression (status: in-progress)
    │       Ghi chú lâm sàng ban đầu
    │
    ├── 4. Tasks (từ PlanDefinition)
    │       Các bước khám theo mẫu đã chọn
    │       VD: "Đo thị lực", "Khúc xạ", "Đo trục nhãn cầu"
    │
    └── 5. ChargeItem (nếu có mã CPT)
            Phí khám ban đầu
```

Sau khi tạo → tự động chuyển tới trang **Encounter Chart**.

---

## Giai đoạn 6: Thực hiện khám bệnh

### 6.1 Giao diện Encounter Chart

URL: `/Patient/{patientId}/Encounter/{encounterId}`

Gồm 2 tab chính:

#### Tab "Note & Tasks" - Ghi chú và thực hiện khám

**Phần Chart Note** (phía trên):
- Vùng text lớn để bác sĩ ghi chú quá trình khám
- **Tự động lưu** mỗi 2 giây khi gõ
- Ví dụ ghi chú khám cận thị:

```
Bệnh nhân Lê Hoàng An, 11 tuổi
- Lý do khám: tái khám kiểm soát cận thị 3 tháng
- Thị lực OD: 20/20 (kính -3.50D), OS: 20/20 (kính -3.25D)
- Khúc xạ: OD SPH -3.50 CYL -0.50 x 180, OS SPH -3.25 CYL -0.75 x 175
- Trục nhãn cầu: OD 24.85mm (+0.15mm), OS 24.72mm (+0.12mm)
- Nhận xét: tiến triển trong giới hạn kiểm soát
- Kế hoạch: tiếp tục Atropine 0.01%, tái khám 3 tháng
```

**Phần Tasks** (phía dưới):
- Hiện danh sách các bước khám từ Care Template
- Mỗi task có thể là:

| Loại Task | Mô tả | Hành động |
|-----------|-------|-----------|
| **Questionnaire** | Biểu mẫu cần điền | Điền form → lưu QuestionnaireResponse |
| **ServiceRequest** | Yêu cầu xét nghiệm | Tạo DiagnosticReport kết quả |
| **Simple Task** | Công việc đơn giản | Đánh dấu hoàn thành |

Quy trình thực hiện từng task:

```
ready → in-progress → completed
  │         │             │
  │         │             └── Đã hoàn thành bước khám
  │         └── Đang thực hiện
  └── Chờ thực hiện
```

### 6.2 Cập nhật trạng thái Encounter

Sử dụng dropdown trạng thái ở header:

```
planned ──→ arrived ──→ in-progress ──→ finished
   │           │            │              │
   │           │            │              └── Khám xong
   │           │            └── Đang khám
   │           └── Bệnh nhân đã đến
   └── Đã đặt lịch
```

- Khi chuyển sang **in-progress**: tự động ghi nhận giờ bắt đầu khám
- Khi chuyển sang **finished**: tự động ghi nhận giờ kết thúc

### 6.3 Tab "Details & Billing" - Chẩn đoán và chi phí

#### Phần Visit Details
- Chọn/đổi Practitioner
- Sửa giờ check-in / check-out

#### Phần Conditions (Chẩn đoán)
Click **"Add"** để thêm chẩn đoán:

| Trường | Ví dụ cận thị |
|--------|--------------|
| Code (ICD-10) | H52.1 - Myopia |
| Severity | Moderate |
| Clinical Status | Active |
| Note | Cận thị trung bình, tiến triển ổn định |

Chẩn đoán tự động liên kết với Encounter và hiển thị mã ICD-10.

#### Phần Charge Items (Chi phí)
- Thêm mã CPT cho các dịch vụ đã thực hiện
- Hệ thống tự tính tổng chi phí
- Đồng bộ với Claim (hóa đơn)

---

## Giai đoạn 7: Ký và khóa hồ sơ

### 7.1 Điều kiện ký

- Encounter phải ở trạng thái **finished**
- Chart note đang ở trạng thái **Unsigned**

### 7.2 Thực hiện ký

Click biểu tượng khóa (lock) ở header → hiện dialog với 2 lựa chọn:

#### Lựa chọn 1: "Sign & Lock Note" (Ký và khóa - Khuyến nghị)

| Hành động tự động | Mô tả |
|-------------------|-------|
| Tasks → completed | Tất cả tasks chưa hoàn thành → đánh dấu hoàn thành |
| ClinicalImpression → completed | Ghi chú lâm sàng → hoàn tất |
| Tạo Provenance | Bản ghi chữ ký điện tử (ai ký, lúc nào) |
| Khóa hồ sơ | Toàn bộ encounter → chỉ đọc, không sửa được |

Sau khi ký và khóa:
- Hồ sơ khám **không thể sửa đổi**
- Nút **Submit Claim** (gửi thanh toán) được bật
- Có thể xuất hồ sơ

#### Lựa chọn 2: "Just Sign" (Chỉ ký)

- Tạo Provenance (bản ghi chữ ký)
- Hồ sơ **vẫn có thể sửa** (thêm addendum)
- Chưa khóa hoàn toàn

### 7.3 Addendum (Bổ sung sau khi ký)

Nếu chọn "Just Sign", bác sĩ có thể:
- Thêm ghi chú bổ sung vào chart note
- Sửa đổi chẩn đoán
- Ký lại để khóa hoàn toàn

---

## Giai đoạn 8: Thanh toán và xuất hồ sơ

### 8.1 Xem Claim (Hóa đơn)

Sau khi **Sign & Lock**, tab "Details & Billing" hiển thị:

- **Claim Status**: trạng thái hóa đơn
- **Tổng chi phí**: tính từ ChargeItems
- **Chẩn đoán**: mã ICD-10 liên kết

### 8.2 Chọn Coverage (Bảo hiểm)

- Chọn gói bảo hiểm của bệnh nhân (nếu có)
- Hoặc chọn **"Self-pay"** (tự trả)

### 8.3 Submit Claim

Click **"Submit Claim"** → gửi hóa đơn đến hệ thống thanh toán.

### 8.4 Xuất hồ sơ

| Định dạng | Mô tả |
|-----------|-------|
| CMS 1500 Form | Mẫu hóa đơn y tế chuẩn (PDF) |
| EDI X12 | Định dạng điện tử |
| NUCC Crosswalk | File CSV |

---

## Phụ lục: Sơ đồ tổng quan

### Quy trình đầy đủ

```
┌─────────────────────────────────────────────────────────────┐
│                    GIAI ĐOẠN CÀI ĐẶT                       │
│                                                             │
│  Docker (PostgreSQL + Redis)                                │
│       ↓                                                     │
│  npm install → npm run build:fast                           │
│       ↓                                                     │
│  Khởi chạy: Server + Admin App + Provider App               │
└─────────────────────┬───────────────────────────────────────┘
                      ↓
┌─────────────────────────────────────────────────────────────┐
│                 GIAI ĐOẠN CẤU HÌNH (Admin App)              │
│                                                             │
│  1. Bật features (bots, ai)                                 │
│  2. Tạo Organization (phòng khám)                           │
│  3. Tạo Practitioner (bác sĩ) + tài khoản                  │
│  4. Tạo ValueSet (loại khám: AMB, VR...)                    │
│  5. Tạo PlanDefinition (mẫu kế hoạch khám)                 │
│  6. Upload US Core Profiles                                 │
│  7. Cấu hình AI key (tùy chọn)                             │
└─────────────────────┬───────────────────────────────────────┘
                      ↓
┌─────────────────────────────────────────────────────────────┐
│              GIAI ĐOẠN VẬN HÀNH (Provider App)              │
│                                                             │
│  ┌──────────────┐                                           │
│  │ Đăng ký      │  Tạo hồ sơ bệnh nhân mới                │
│  │ bệnh nhân    │  (tên, ngày sinh, giới tính, SĐT...)     │
│  └──────┬───────┘                                           │
│         ↓                                                   │
│  ┌──────────────┐                                           │
│  │ Đặt lịch     │  Calendar → chọn slot → chọn patient     │
│  │ khám         │  → chọn Class + Care Template             │
│  └──────┬───────┘                                           │
│         ↓                                                   │
│  ┌──────────────┐  Tự động tạo:                             │
│  │ Tạo Visit    │  Appointment + Encounter +                │
│  │              │  ClinicalImpression + Tasks               │
│  └──────┬───────┘                                           │
│         ↓                                                   │
│  ┌──────────────┐  Encounter: planned → arrived             │
│  │ Bệnh nhân   │            → in-progress                  │
│  │ đến khám    │                                            │
│  └──────┬───────┘                                           │
│         ↓                                                   │
│  ┌──────────────┐                                           │
│  │ KHÁM BỆNH   │  Tab "Note & Tasks":                      │
│  │              │  - Ghi chart note (tự động lưu)           │
│  │              │  - Hoàn thành từng task theo thứ tự       │
│  │              │  - Ghi kết quả đo lường                   │
│  │              │                                           │
│  │              │  Tab "Details & Billing":                  │
│  │              │  - Thêm chẩn đoán (ICD-10)               │
│  │              │  - Thêm chi phí (CPT codes)               │
│  └──────┬───────┘                                           │
│         ↓                                                   │
│  ┌──────────────┐  Encounter: in-progress → finished        │
│  │ Kết thúc     │                                           │
│  │ khám         │                                           │
│  └──────┬───────┘                                           │
│         ↓                                                   │
│  ┌──────────────┐  Sign & Lock:                             │
│  │ Ký & khóa    │  - Tasks → completed                     │
│  │ hồ sơ        │  - Tạo Provenance (chữ ký số)            │
│  │              │  - Hồ sơ → chỉ đọc                       │
│  └──────┬───────┘                                           │
│         ↓                                                   │
│  ┌──────────────┐                                           │
│  │ Thanh toán   │  Submit Claim → Export CMS 1500           │
│  │ & xuất       │                                           │
│  └──────────────┘                                           │
└─────────────────────────────────────────────────────────────┘
```

### Resources được tạo trong 1 lượt khám

```
Appointment (lịch hẹn)
  └── Encounter (lượt khám)
        ├── ClinicalImpression (ghi chú lâm sàng)
        ├── Task 1: "Đo thị lực" (từ PlanDefinition)
        ├── Task 2: "Khúc xạ tự động"
        ├── Task 3: "Đo trục nhãn cầu"
        ├── Task 4: "Tư vấn kết quả"
        ├── Condition: H52.1 - Myopia (chẩn đoán)
        ├── ChargeItem: CPT 92004 (chi phí khám)
        ├── Provenance (bản ghi chữ ký)
        └── Claim (hóa đơn thanh toán)
```

### Trạng thái Encounter qua các giai đoạn

```
planned ──────→ arrived ──────→ in-progress ──────→ finished
   │               │                │                  │
   │               │                │                  │
Mới tạo visit  BN đến phòng    Đang khám         Khám xong
Appointment:   khám            Ghi note,          Ký & khóa
booked         Appointment:    thực hiện tasks    hồ sơ
               checked-in      Thêm chẩn đoán    Submit claim
                                                  Xuất hồ sơ
```

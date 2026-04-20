// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { MedplumClient } from '@medplum/core';
import { formatAddress, formatHumanName } from '@medplum/core';
import type {
  Dosage,
  HumanName,
  MedicationRequest,
  Organization,
  Patient,
  Practitioner,
} from '@medplum/fhirtypes';

/**
 * Prints a prescription following Vietnamese Ministry of Health format (TT 52/2017/TT-BYT).
 * Opens a new window with the formatted prescription and triggers print dialog.
 */
export async function printPrescription(medplum: MedplumClient, medicationRequest: MedicationRequest): Promise<void> {
  // Load related resources
  const [patient, practitioner] = await Promise.all([
    medicationRequest.subject?.reference
      ? medplum.readReference({ reference: medicationRequest.subject.reference } as any).catch(() => undefined)
      : undefined,
    medicationRequest.requester?.reference
      ? medplum.readReference({ reference: medicationRequest.requester.reference } as any).catch(() => undefined)
      : undefined,
  ]);

  const pat = patient as Patient | undefined;
  const pract = practitioner as Practitioner | undefined;

  // Load organization: prefer patient's managingOrganization, then practitioner's PractitionerRole org
  const organization = await loadOrganization(medplum, pat, pract);

  // Patient info
  const patientName = pat?.name?.[0] ? formatHumanName(pat.name[0] as HumanName) : (medicationRequest.subject?.display || '...');
  const patientDob = pat?.birthDate ? formatDateVN(pat.birthDate) : '';
  const patientGender = getGenderVN(pat?.gender);
  const patientAddress = pat?.address?.[0] ? formatAddress(pat.address[0]) : '';
  const patientWeight = ''; // Could be from Observation if needed
  const patientPhone = pat?.telecom?.find(t => t.system === 'phone')?.value || '';

  // Practitioner info
  const practitionerName = pract?.name?.[0] ? formatHumanName(pract.name[0] as HumanName) : (medicationRequest.requester?.display || '...');

  // Organization info
  const orgName = organization?.name || 'Phòng khám';
  const orgAddress = organization?.address?.[0] ? formatAddress(organization.address[0]) : '';
  const orgPhone = organization?.telecom?.find(t => t.system === 'phone')?.value || '';

  // Medication info
  const medicationName = getMedicationName(medicationRequest);
  const dosageInstructions = medicationRequest.dosageInstruction || [];
  const authoredDate = medicationRequest.authoredOn ? formatDateVN(medicationRequest.authoredOn) : formatDateVN(new Date().toISOString());

  // Diagnosis from reasonCode
  const diagnosis = medicationRequest.reasonCode?.map(rc => rc.text || rc.coding?.[0]?.display || '').filter(Boolean).join(', ') || '';

  // Build medication rows
  const medRows = buildMedicationRow(1, medicationName, dosageInstructions, medicationRequest);

  const now = new Date();

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<title>Đơn thuốc - ${patientName}</title>
<style>
  @media print {
    body { margin: 0; }
    @page { size: A5 portrait; margin: 10mm 15mm; }
    .print-btn { display: none !important; }
  }
  * { box-sizing: border-box; }
  body {
    font-family: 'Times New Roman', serif;
    font-size: 13px;
    line-height: 1.6;
    max-width: 600px;
    margin: 15px auto;
    color: #000;
    padding: 0 10px;
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 5px;
  }
  .header-left { width: 55%; }
  .header-right { width: 40%; text-align: center; font-size: 11px; }
  .org-name { font-weight: bold; font-size: 13px; text-transform: uppercase; }
  .title { text-align: center; margin: 10px 0 8px; }
  .title h2 { font-size: 18px; margin: 0; text-transform: uppercase; letter-spacing: 2px; }
  .title .date-line { font-style: italic; font-size: 12px; margin-top: 3px; }
  .patient-info { margin: 8px 0; border: 1px solid #ccc; padding: 8px 10px; border-radius: 4px; }
  .patient-info .row { display: flex; margin: 2px 0; }
  .patient-info .label { font-weight: bold; min-width: 120px; }
  .patient-info .row-inline { display: flex; gap: 20px; }
  table.meds { width: 100%; border-collapse: collapse; margin: 5px 0; }
  table.meds th, table.meds td { border: 1px solid #000; padding: 5px 8px; font-size: 12px; }
  table.meds th { background: #f5f5f5; font-weight: bold; text-align: center; }
  table.meds td.med-name { font-weight: bold; }
  .advice { margin: 8px 0; padding: 5px 0; font-style: italic; }
  .advice-label { font-weight: bold; font-style: normal; }
  .signatures {
    display: flex;
    justify-content: space-between;
    margin-top: 25px;
    text-align: center;
  }
  .sig-block { width: 45%; }
  .sig-block .sig-title { font-weight: bold; font-size: 12px; }
  .sig-block .sig-note { font-style: italic; font-size: 11px; color: #555; }
  .sig-block .sig-name { margin-top: 50px; font-weight: bold; }
  .footer { margin-top: 15px; font-size: 11px; color: #666; text-align: center; border-top: 1px solid #ddd; padding-top: 5px; }
  .print-btn {
    text-align: center;
    margin: 15px 0;
  }
  .print-btn button {
    padding: 10px 30px;
    font-size: 14px;
    cursor: pointer;
    background: #228be6;
    color: #fff;
    border: none;
    border-radius: 4px;
    margin: 0 5px;
  }
  .print-btn button:hover { background: #1c7ed6; }
</style>
</head>
<body>
  <div class="header">
    <div class="header-left">
      <div class="org-name">${escapeHtml(orgName)}</div>
      ${orgAddress ? '<div>' + escapeHtml(orgAddress) + '</div>' : ''}
      ${orgPhone ? '<div>ĐT: ' + escapeHtml(orgPhone) + '</div>' : ''}
    </div>
    <div class="header-right">
      <div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b></div>
      <div>Độc lập - Tự do - Hạnh phúc</div>
      <div style="margin-top:3px; font-size:10px;">Mẫu theo TT 52/2017/TT-BYT</div>
    </div>
  </div>

  <div class="title">
    <h2>Đơn thuốc</h2>
    <div class="date-line">Ngày ${now.getDate()} tháng ${now.getMonth() + 1} năm ${now.getFullYear()}</div>
  </div>

  <div class="patient-info">
    <div class="row">
      <span class="label">Họ và tên:</span>
      <span><b>${escapeHtml(patientName)}</b></span>
    </div>
    <div class="row-inline">
      ${patientDob ? '<div class="row"><span class="label">Ngày sinh:</span> <span>' + patientDob + '</span></div>' : ''}
      <div class="row"><span class="label">Giới tính:</span> <span>${patientGender}</span></div>
      ${patientWeight ? '<div class="row"><span class="label">Cân nặng:</span> <span>' + patientWeight + ' kg</span></div>' : ''}
    </div>
    ${patientAddress ? '<div class="row"><span class="label">Địa chỉ:</span> <span>' + escapeHtml(patientAddress) + '</span></div>' : ''}
    ${patientPhone ? '<div class="row"><span class="label">Điện thoại:</span> <span>' + escapeHtml(patientPhone) + '</span></div>' : ''}
    ${diagnosis ? '<div class="row"><span class="label">Chẩn đoán:</span> <span>' + escapeHtml(diagnosis) + '</span></div>' : ''}
  </div>

  <table class="meds">
    <thead>
      <tr>
        <th style="width:5%">STT</th>
        <th style="width:35%">Tên thuốc</th>
        <th style="width:15%">Số lượng</th>
        <th style="width:45%">Cách dùng</th>
      </tr>
    </thead>
    <tbody>
      ${medRows}
    </tbody>
  </table>

  <div class="advice">
    <span class="advice-label">Lời dặn:</span> ${escapeHtml(getPatientInstructions(dosageInstructions) || 'Tái khám theo lịch hẹn. Liên hệ bác sĩ nếu có bất thường.')}
  </div>

  <div style="text-align:right; font-size:12px; margin: 5px 0;">
    <i>Ngày kê đơn: ${authoredDate}</i>
  </div>

  <div class="signatures">
    <div class="sig-block">
      <div class="sig-title">Người bệnh</div>
      <div class="sig-note">(Ký, ghi rõ họ tên)</div>
      <div class="sig-name">${escapeHtml(patientName)}</div>
    </div>
    <div class="sig-block">
      <div class="sig-title">Bác sĩ kê đơn</div>
      <div class="sig-note">(Ký, ghi rõ họ tên)</div>
      <div class="sig-name">${escapeHtml(practitionerName)}</div>
    </div>
  </div>

  <div class="footer">
    Đơn thuốc có giá trị 5 ngày kể từ ngày kê.
  </div>

  <div class="print-btn">
    <button onclick="window.print()">🖨️ In đơn thuốc</button>
    <button onclick="window.close()" style="background:#868e96;">Đóng</button>
  </div>
</body>
</html>`;

  const win = window.open('', '_blank');
  if (win) {
    win.document.write(html);
    win.document.close();
  }
}

async function loadOrganization(
  medplum: MedplumClient,
  patient?: Patient,
  practitioner?: Practitioner
): Promise<Organization | undefined> {
  try {
    // 1. Try patient's managingOrganization
    if (patient?.managingOrganization?.reference) {
      const org = await medplum.readReference(patient.managingOrganization as any).catch(() => undefined);
      if (org?.resourceType === 'Organization') {
        return org as Organization;
      }
    }

    // 2. Try practitioner's PractitionerRole → organization
    if (practitioner?.id) {
      const roles = await medplum.searchResources('PractitionerRole', {
        practitioner: `Practitioner/${practitioner.id}`,
        _count: '1',
      }).catch(() => []);
      if (roles?.[0]?.organization?.reference) {
        const org = await medplum.readReference(roles[0].organization as any).catch(() => undefined);
        if (org?.resourceType === 'Organization') {
          return org as Organization;
        }
      }
    }

    // 3. Fallback: search for organizations with Vietnamese-sounding names or the first active one
    const orgs = await medplum.searchResources('Organization', {
      _count: '10',
      _sort: '-_lastUpdated',
    });
    // Prefer non-default organizations (skip Medplum default ones)
    const preferred = orgs?.find(o => o.name && !o.name.startsWith('PCP'));
    return preferred || orgs?.[0];
  } catch {
    return undefined;
  }
}

function getMedicationName(med: MedicationRequest): string {
  if (med.medicationCodeableConcept) {
    return med.medicationCodeableConcept.text || med.medicationCodeableConcept.coding?.[0]?.display || 'Thuốc';
  }
  if (med.medicationReference?.display) {
    return med.medicationReference.display;
  }
  // Check contained resources
  if (med.contained) {
    for (const contained of med.contained) {
      if (contained.resourceType === 'Medication') {
        const medication = contained as any;
        return medication.code?.text || medication.code?.coding?.[0]?.display || 'Thuốc';
      }
    }
  }
  return 'Thuốc';
}

function formatDosageInstruction(dosage: Dosage): string {
  const parts: string[] = [];

  // Text instruction
  if (dosage.text) {
    return dosage.text;
  }

  // Dose
  const doseRate = dosage.doseAndRate?.[0];
  if (doseRate?.doseQuantity) {
    parts.push(`${doseRate.doseQuantity.value} ${doseRate.doseQuantity.unit || ''}`);
  }

  // Route
  if (dosage.route?.text || dosage.route?.coding?.[0]?.display) {
    parts.push(dosage.route.text || dosage.route.coding?.[0]?.display || '');
  }

  // Timing
  if (dosage.timing?.repeat) {
    const repeat = dosage.timing.repeat;
    if (repeat.frequency && repeat.period && repeat.periodUnit) {
      const unitMap: Record<string, string> = { h: 'giờ', d: 'ngày', wk: 'tuần', mo: 'tháng' };
      parts.push(`${repeat.frequency} lần/${repeat.period} ${unitMap[repeat.periodUnit] || repeat.periodUnit}`);
    }
  }
  if (dosage.timing?.code?.text) {
    parts.push(dosage.timing.code.text);
  }

  // Additional instructions
  if (dosage.additionalInstruction) {
    for (const inst of dosage.additionalInstruction) {
      if (inst.text) {
        parts.push(inst.text);
      }
    }
  }

  return parts.join(', ') || 'Theo chỉ định của bác sĩ';
}

function getQuantityDisplay(med: MedicationRequest): string {
  const dispense = med.dispenseRequest;
  if (dispense?.quantity) {
    return `${dispense.quantity.value || ''} ${dispense.quantity.unit || ''}`.trim();
  }
  return '';
}

function buildMedicationRow(index: number, name: string, dosageInstructions: Dosage[], med: MedicationRequest): string {
  const usage = dosageInstructions.map(d => formatDosageInstruction(d)).join('; ');
  const quantity = getQuantityDisplay(med);

  return `<tr>
    <td style="text-align:center">${index}</td>
    <td class="med-name">${escapeHtml(name)}</td>
    <td style="text-align:center">${escapeHtml(quantity) || '-'}</td>
    <td>${escapeHtml(usage)}</td>
  </tr>`;
}

function getPatientInstructions(dosageInstructions: Dosage[]): string {
  for (const d of dosageInstructions) {
    if (d.patientInstruction) {
      return d.patientInstruction;
    }
  }
  return '';
}

function formatDateVN(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    return `${d.getDate().toString().padStart(2, '0')}/${(d.getMonth() + 1).toString().padStart(2, '0')}/${d.getFullYear()}`;
  } catch {
    return dateStr;
  }
}

function getGenderVN(gender: string | undefined): string {
  switch (gender) {
    case 'male': return 'Nam';
    case 'female': return 'Nữ';
    case 'other': return 'Khác';
    default: return '';
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

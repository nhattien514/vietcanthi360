// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Button, Card, Flex, Group, Menu, Skeleton, Stack, Tooltip } from '@mantine/core';
import { useDebouncedCallback } from '@mantine/hooks';
import { notifications, showNotification } from '@mantine/notifications';
import type { WithId } from '@medplum/core';
import { getIdentifier, getReferenceString, HTTP_HL7_ORG } from '@medplum/core';
import type {
  Bot,
  ChargeItem,
  Claim,
  ClaimDiagnosis,
  Condition,
  Coverage,
  Encounter,
  EncounterDiagnosis,
  Media,
  Organization,
  Patient,
  Practitioner,
} from '@medplum/fhirtypes';
import { t, useMedplum } from '@medplum/react';
import { IconCircleOff, IconDownload, IconFileText, IconPrinter, IconSend } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SAVE_TIMEOUT_MS } from '../../config/constants';
import { useDebouncedUpdateResource } from '../../hooks/useDebouncedUpdateResource';
import { ChartNoteStatus } from '../../types/encounter';
import { calculateTotalPrice } from '../../utils/chargeitems';
import { createClaimFromEncounter, getCptChargeItems } from '../../utils/claims';
import { createSelfPayCoverage, isSelfPayCoverage, SELF_PAY_VALUE } from '../../utils/coverage';
import { showErrorNotification } from '../../utils/notifications';
import { ChargeItemList } from '../ChargeItem/ChargeItemList';
import { ConditionList } from '../Conditions/ConditionList';
import { ClaimSubmittedPanel } from './ClaimSubmittedPanel';
import { SubmitClaimModal } from './SubmitClaimModal';
import { VisitDetailsPanel } from './VisitDetailsPanel';

const CANDID_IDENTIFIER_SYSTEM = 'https://candidhealth.com/encounter-id';

interface CandidServiceLine {
  chargeAmountCents?: number;
}

interface CandidFullEncounter {
  encounterId?: string;
  createdAt?: string;
  claims?: { status?: string }[];
  serviceLines?: CandidServiceLine[];
}

interface CandidBotResponse {
  fullEncounter?: CandidFullEncounter;
}

export interface BillingTabProps {
  patient: WithId<Patient>;
  encounter: WithId<Encounter>;
  setEncounter: (encounter: WithId<Encounter>) => void;
  practitioner: WithId<Practitioner> | undefined;
  setPractitioner: (practitioner: WithId<Practitioner>) => void;
  chargeItems: WithId<ChargeItem>[] | undefined;
  setChargeItems: (chargeItems: WithId<ChargeItem>[]) => void;
  claim: WithId<Claim> | undefined;
  setClaim: (claim: WithId<Claim>) => void;
  chartNoteStatus: ChartNoteStatus;
}

export const BillingTab = (props: BillingTabProps): JSX.Element => {
  const {
    encounter,
    setEncounter,
    claim,
    patient,
    practitioner,
    setPractitioner,
    chargeItems,
    setChargeItems,
    setClaim,
    chartNoteStatus,
  } = props;
  const medplum = useMedplum();
  const candidEncounterId = claim ? getIdentifier(claim, CANDID_IDENTIFIER_SYSTEM) : undefined;
  const [conditions, setConditions] = useState<Condition[]>([]);
  const [coverages, setCoverages] = useState<WithId<Coverage>[]>([]);
  const [coverage, setCoverage] = useState<WithId<Coverage> | undefined>();
  const [submitting, setSubmitting] = useState(false);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [billingBot, setBillingBot] = useState<WithId<Bot> | null | undefined>(undefined);
  const [getEncounterBot, setGetEncounterBot] = useState<WithId<Bot> | null | undefined>(undefined);
  const [candidStatus, setCandidStatus] = useState<string | undefined>();
  const [candidCreatedAt, setCandidCreatedAt] = useState<string | undefined>();
  const [resolvedCandidEncounterId, setResolvedCandidEncounterId] = useState<string | undefined>();
  const [candidClaimAmount, setCandidClaimAmount] = useState<number | undefined>();
  const [candidLoading, setCandidLoading] = useState(false);
  const [backgroundChecking, setBackgroundChecking] = useState(false);
  const [org, setOrg] = useState<Organization | undefined>();
  const conditionsRef = useRef(conditions);
  conditionsRef.current = conditions;
  const claimRef = useRef(claim);
  claimRef.current = claim;
  const debouncedUpdateResource = useDebouncedUpdateResource(medplum);
  const debouncedUpdateClaim = useDebouncedUpdateResource(medplum);

  useEffect(() => {
    if (encounter.serviceProvider?.reference) {
      medplum
        .readReference({ reference: encounter.serviceProvider.reference } as any)
        .then((result) => setOrg(result as Organization))
        .catch(() => {
          // Fallback: search first Organization in project
          medplum.searchOne('Organization', { _sort: '-_lastUpdated' })
            .then((result) => { if (result) setOrg(result); })
            .catch(() => undefined);
        });
    } else {
      medplum.searchOne('Organization', { _sort: '-_lastUpdated' })
        .then((result) => { if (result) setOrg(result); })
        .catch(() => undefined);
    }
  }, [medplum, encounter.serviceProvider?.reference]);

  useEffect(() => {
    const fetchCoverage = async (): Promise<void> => {
      if (!patient) {
        return;
      }
      const results = await medplum.searchResources(
        'Coverage',
        `patient=${getReferenceString(patient)}&status=active&_sort=-_lastUpdated`
      );
      if (results.length > 0) {
        setCoverages(results);
        setCoverage(results.find((c) => !isSelfPayCoverage(c)) ?? results[0]);
      } else {
        const selfPay = await createSelfPayCoverage(medplum, patient);
        const selfPayWithId = selfPay as WithId<Coverage>;
        setCoverages([selfPayWithId]);
        setCoverage(selfPayWithId);
      }
    };

    fetchCoverage().catch((err) => showErrorNotification(err));
  }, [medplum, patient]);

  useEffect(() => {
    medplum
      .searchOne('Bot', { identifier: 'https://medplum.com/integrations/candid-health|send-to-candid' })
      .then((bot) => setBillingBot(bot ?? null))
      .catch(() => setBillingBot(null));
  }, [medplum]);

  useEffect(() => {
    medplum
      .searchOne('Bot', { identifier: 'https://medplum.com/integrations/candid-health|get-encounter' })
      .then((bot) => setGetEncounterBot(bot ?? null))
      .catch(() => setGetEncounterBot(null));
  }, [medplum]);

  const processCandidResponse = useCallback((result: CandidBotResponse): void => {
    const encounterId = result?.fullEncounter?.encounterId;
    if (encounterId) {
      setResolvedCandidEncounterId(encounterId);
    }
    const status = result?.fullEncounter?.claims?.[0]?.status;
    if (status) {
      setCandidStatus(status);
    }
    const createdAt = result?.fullEncounter?.createdAt;
    if (createdAt) {
      setCandidCreatedAt(createdAt);
    }
    const serviceLines = result?.fullEncounter?.serviceLines;
    if (serviceLines?.length) {
      const totalCents = serviceLines.reduce(
        (sum: number, line: CandidServiceLine) => sum + (line.chargeAmountCents ?? 0),
        0
      );
      setCandidClaimAmount(totalCents / 100);
    }
  }, []);

  const fetchCandidEncounter = useCallback(async (): Promise<void> => {
    if (!getEncounterBot || !claimRef.current) {
      return;
    }
    const payload = candidEncounterId ? { encounterId: candidEncounterId } : { externalId: encounter.id };
    setCandidLoading(true);
    try {
      const result = await medplum.executeBot(getEncounterBot.id, payload, 'application/json');
      processCandidResponse(result);
    } catch (err) {
      showErrorNotification('Unable to fetch Candid Health claim: ' + err);
    } finally {
      setCandidLoading(false);
    }
  }, [candidEncounterId, encounter.id, getEncounterBot, medplum, processCandidResponse]);

  useEffect(() => {
    if (!candidEncounterId) {
      return;
    }
    fetchCandidEncounter().catch(showErrorNotification);
  }, [candidEncounterId, fetchCandidEncounter]);

  // Background safeguard: if claim exists but has no Candid encounter ID, silently check via externalId.
  useEffect(() => {
    if (!claim?.id || candidEncounterId || !getEncounterBot) {
      return;
    }
    setBackgroundChecking(true);
    medplum
      .executeBot(getEncounterBot.id, { externalId: encounter.id }, 'application/json')
      .then(processCandidResponse)
      .catch(() => undefined)
      .finally(() => setBackgroundChecking(false));
  }, [claim?.id, candidEncounterId, encounter.id, getEncounterBot, medplum, processCandidResponse]);

  const handleDiagnosisChange = useCallback(
    async (diagnosis: EncounterDiagnosis[]): Promise<void> => {
      const updatedEncounter = { ...encounter, diagnosis };
      setEncounter(updatedEncounter);
      await debouncedUpdateResource(updatedEncounter);
    },
    [encounter, setEncounter, debouncedUpdateResource]
  );

  // Creates the claim if it doesn't exist yet, otherwise updates it with the given patch.
  // Always folds in current diagnosis and insurance so every save is complete.
  // Pass creationArgs to override encounter/practitioner/items used at creation time.
  const syncClaim = useCallback(
    async (
      patch: Partial<Claim> = {},
      creationArgs?: { enc?: WithId<Encounter>; prac?: WithId<Practitioner>; items?: WithId<ChargeItem>[] }
    ): Promise<void> => {
      const currentClaim = claimRef.current;
      if (currentClaim) {
        const updatedClaim = {
          ...currentClaim,
          diagnosis: createDiagnosisArray(conditionsRef.current),
          ...(coverage && {
            insurance: [{ sequence: 1, focal: true, coverage: { reference: getReferenceString(coverage) } }],
          }),
          ...patch,
        };
        setClaim(updatedClaim);
        debouncedUpdateClaim(updatedClaim).catch((err) => showErrorNotification(err));
        return;
      }
      const enc = creationArgs?.enc ?? encounter;
      const prac = creationArgs?.prac ?? practitioner;
      const items = creationArgs?.items ?? chargeItems;
      if (!patient?.id || !enc?.id || !prac?.id || !items?.length) {
        return;
      }
      const newClaim = await createClaimFromEncounter(medplum, patient, enc, prac, items);
      if (newClaim) {
        setClaim(newClaim);
      }
    },
    [chargeItems, coverage, debouncedUpdateClaim, encounter, medplum, patient, practitioner, setClaim]
  );

  // Re-sync claim whenever conditions, coverage, or claim id changes.
  useEffect(() => {
    if (!claimRef.current) {
      return;
    }
    syncClaim().catch((err) => showErrorNotification(err));
  }, [conditions, coverage, claim?.id, syncClaim]);

  const handleEncounterChange = useDebouncedCallback(async (updatedEncounter: Encounter): Promise<void> => {
    try {
      const savedEncounter = await medplum.updateResource(updatedEncounter);
      setEncounter(savedEncounter);

      let currentPractitioner = practitioner;
      if (savedEncounter?.participant?.[0]?.individual) {
        const practitionerResult = await medplum.readReference(savedEncounter.participant[0].individual);
        currentPractitioner = practitionerResult as WithId<Practitioner>;
        setPractitioner(currentPractitioner);
      }

      if (!patient?.id || !savedEncounter?.id || !currentPractitioner?.id || !chargeItems?.length) {
        return;
      }

      await syncClaim(
        { provider: { reference: getReferenceString(currentPractitioner) } },
        { enc: savedEncounter, prac: currentPractitioner }
      );
    } catch (err) {
      showErrorNotification(err);
    }
  }, SAVE_TIMEOUT_MS);

  const updateChargeItems = useCallback(
    async (updatedChargeItems: WithId<ChargeItem>[]): Promise<void> => {
      setChargeItems(updatedChargeItems);
      if (!patient?.id || !encounter?.id || !practitioner?.id || !updatedChargeItems.length) {
        return;
      }
      await syncClaim(
        {
          item: getCptChargeItems(updatedChargeItems, { reference: getReferenceString(encounter) }),
          total: { value: calculateTotalPrice(updatedChargeItems) },
        },
        { items: updatedChargeItems }
      );
    },
    [patient, encounter, practitioner, syncClaim, setChargeItems]
  );

  const exportClaimAsCMS1500 = async (): Promise<void> => {
    if (!claim?.id) {
      return;
    }

    const response = await medplum.post<Media>(medplum.fhirUrl('Claim', '$export'), {
      resourceType: 'Parameters',
      parameter: [{ name: 'resource', resource: claim }],
    });

    if (response.resourceType === 'Media' && response.content?.url) {
      window.open(response.content.url, '_blank');
    } else {
      showErrorNotification('Failed to download PDF');
    }
  };

  const exportReceipt06TT = (): void => {
    if (!claim || !patient || !encounter) {
      return;
    }

    const items = chargeItems ?? [];
    const total = calculateTotalPrice(items);
    const totalNum = parseFloat(String(total)) || 0;
    const now = new Date();
    const receiptNo = `PT${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}/${claim.id?.substring(0, 6).toUpperCase()}`;

    // Vietnamese name order: Family + Given (Họ + Tên đệm + Tên)
    const pn = patient.name?.[0];
    const patientName = pn ? [pn.family, ...(pn.given || [])].filter(Boolean).join(' ') : 'N/A';

    const prn = practitioner?.name?.[0];
    const practitionerName = prn
      ? [...(prn.prefix || []), prn.family, ...(prn.given || [])].filter(Boolean).join(' ')
      : '';

    const patientAddr = patient.address?.[0];
    const patientAddress = [patientAddr?.line?.join(', '), patientAddr?.district, patientAddr?.city]
      .filter(Boolean)
      .join(', ') || '...';

    const project = medplum.getProject();
    const orgName = org?.name || project?.name || claim.provider?.display || 'PHÒNG KHÁM';
    const orgAddr = org?.address?.[0];
    const orgAddress = [orgAddr?.line?.join(', '), orgAddr?.district, orgAddr?.city]
      .filter(Boolean)
      .join(', ') || '';
    const orgPhone = org?.telecom?.find((t) => t.system === 'phone')?.value || '';

    const diagnosisText = conditions
      .map((c) => {
        const code = c.code?.coding?.[0]?.code || '';
        const display = c.code?.coding?.[0]?.display || c.code?.text || '';
        return display || code;
      })
      .filter((v, i, a) => a.indexOf(v) === i)
      .join('; ') || 'Khám bệnh';

    const itemRows = items
      .map((item, i) => {
        const code = item.code?.coding?.[0]?.code || '';
        const display = item.code?.coding?.[0]?.display || item.code?.text || 'Dịch vụ';
        const price = item.priceOverride?.value || 0;
        return `<tr>
          <td style="text-align:center">${i + 1}</td>
          <td>${code ? code + ' - ' : ''}${display}</td>
          <td style="text-align:center">1</td>
          <td style="text-align:right">${price.toLocaleString('vi-VN')}</td>
          <td style="text-align:right">${price.toLocaleString('vi-VN')}</td>
        </tr>`;
      })
      .join('');

    const numberToVietnamese = (n: number): string => {
      if (n === 0) return 'Không đồng';
      const units = ['', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
      const groups = ['', 'nghìn', 'triệu', 'tỷ'];
      const readGroup = (num: number): string => {
        const h = Math.floor(num / 100);
        const t = Math.floor((num % 100) / 10);
        const u = num % 10;
        let s = '';
        if (h > 0) s += units[h] + ' trăm ';
        if (t > 1) s += units[t] + ' mươi ';
        else if (t === 1) s += 'mười ';
        else if (h > 0 && u > 0) s += 'lẻ ';
        if (t > 1 && u === 5) s += 'lăm';
        else if (t > 0 && u === 1 && t !== 1) s += 'mốt';
        else if (u > 0) s += units[u];
        return s.trim();
      };
      const parts: string[] = [];
      let remaining = Math.floor(n);
      let groupIdx = 0;
      while (remaining > 0) {
        const group = remaining % 1000;
        if (group > 0) parts.unshift(readGroup(group) + ' ' + groups[groupIdx]);
        remaining = Math.floor(remaining / 1000);
        groupIdx++;
      }
      const result = parts.join(' ').trim();
      return result.charAt(0).toUpperCase() + result.slice(1) + ' đồng';
    };

    const html = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<title>Biên lai thu tiền 06-TT</title>
<style>
  @media print { body { margin: 0; } @page { size: A4 portrait; margin: 15mm 20mm; } }
  body { font-family: 'Times New Roman', serif; font-size: 13px; line-height: 1.5; max-width: 800px; margin: 20px auto; color: #000; }
  .header { display: flex; justify-content: space-between; margin-bottom: 10px; }
  .header-left { width: 55%; }
  .header-right { width: 40%; text-align: center; font-size: 12px; }
  .org-name { font-weight: bold; font-size: 14px; text-transform: uppercase; }
  .title { text-align: center; margin: 15px 0 5px; }
  .title h2 { font-size: 18px; margin: 0; text-transform: uppercase; }
  .title .sub { font-style: italic; font-size: 13px; }
  .info-row { margin: 4px 0; }
  .info-label { font-weight: bold; }
  table.items { width: 100%; border-collapse: collapse; margin: 10px 0; }
  table.items th, table.items td { border: 1px solid #000; padding: 5px 8px; font-size: 12px; }
  table.items th { background: #f0f0f0; font-weight: bold; text-align: center; }
  .total-row td { font-weight: bold; }
  .amount-words { margin: 8px 0; font-style: italic; }
  .signatures { display: flex; justify-content: space-between; margin-top: 30px; text-align: center; }
  .sig-block { width: 22%; }
  .sig-block .sig-title { font-weight: bold; font-size: 12px; }
  .sig-block .sig-note { font-style: italic; font-size: 11px; color: #555; }
  .sig-block .sig-name { margin-top: 50px; font-weight: bold; }
  .print-btn { text-align: center; margin: 20px 0; }
  .print-btn button { padding: 10px 30px; font-size: 14px; cursor: pointer; background: #228be6; color: #fff; border: none; border-radius: 4px; }
  @media print { .print-btn { display: none; } }
  .mau-label { font-size: 11px; text-align: right; }
</style>
</head>
<body>
  <div class="header">
    <div class="header-left">
      <div class="org-name">${orgName}</div>
      <div>Địa chỉ: ${orgAddress || '...'}</div>
      ${orgPhone ? '<div>ĐT: ' + orgPhone + '</div>' : ''}
    </div>
    <div class="header-right">
      <div class="mau-label"><b>Mẫu số 06 - TT</b></div>
      <div style="font-size:11px">(Ban hành theo Thông tư số 200/2014/TT-BTC<br>ngày 22/12/2014 của Bộ Tài chính)</div>
    </div>
  </div>

  <div class="title">
    <h2>Biên lai thu tiền</h2>
    <div class="sub">Ngày ${now.getDate()} tháng ${now.getMonth() + 1} năm ${now.getFullYear()}</div>
    <div>Số: <b>${receiptNo}</b></div>
  </div>

  <div class="info-row"><span class="info-label">Họ và tên người nộp tiền:</span> ${patientName}</div>
  <div class="info-row"><span class="info-label">Địa chỉ:</span> ${patientAddress}</div>
  <div class="info-row"><span class="info-label">Lý do nộp:</span> Thanh toán viện phí - ${diagnosisText}</div>
  <div class="info-row"><span class="info-label">Mã bệnh nhân:</span> ${patient.id}</div>
  <div class="info-row"><span class="info-label">Mã lượt khám:</span> ${encounter.id}</div>

  <table class="items">
    <thead>
      <tr>
        <th style="width:5%">STT</th>
        <th style="width:45%">Nội dung</th>
        <th style="width:10%">SL</th>
        <th style="width:20%">Đơn giá (VNĐ)</th>
        <th style="width:20%">Thành tiền (VNĐ)</th>
      </tr>
    </thead>
    <tbody>
      ${itemRows || `<tr><td style="text-align:center">1</td><td>Khám bệnh - ${diagnosisText}</td><td style="text-align:center">1</td><td style="text-align:right">${totalNum.toLocaleString('vi-VN')}</td><td style="text-align:right">${totalNum.toLocaleString('vi-VN')}</td></tr>`}
      <tr class="total-row">
        <td colspan="4" style="text-align:right"><b>Tổng cộng:</b></td>
        <td style="text-align:right"><b>${totalNum.toLocaleString('vi-VN')} VNĐ</b></td>
      </tr>
    </tbody>
  </table>

  <div class="amount-words"><span class="info-label">Số tiền viết bằng chữ:</span> ${numberToVietnamese(totalNum)}</div>

  <div class="signatures">
    <div class="sig-block">
      <div class="sig-title">Người nộp tiền</div>
      <div class="sig-note">(Ký, họ tên)</div>
      <div class="sig-name">${patientName}</div>
    </div>
    <div class="sig-block">
      <div class="sig-title">Người thu tiền</div>
      <div class="sig-note">(Ký, họ tên)</div>
      <div class="sig-name">&nbsp;</div>
    </div>
    <div class="sig-block">
      <div class="sig-title">Kế toán trưởng</div>
      <div class="sig-note">(Ký, họ tên)</div>
      <div class="sig-name">&nbsp;</div>
    </div>
    <div class="sig-block">
      <div class="sig-title">Bác sĩ điều trị</div>
      <div class="sig-note">(Ký, họ tên)</div>
      <div class="sig-name">${practitionerName}</div>
    </div>
  </div>

  <div class="print-btn">
    <button onclick="window.print()">🖨️ In biên lai</button>
  </div>
</body>
</html>`;

    const win = window.open('', '_blank');
    if (win) {
      win.document.write(html);
      win.document.close();
    }
  };

  const submitClaim = useCallback(
    async (claimOverride?: WithId<Claim>): Promise<void> => {
      const claimToSubmit = claimOverride ?? claim;
      if (!claimToSubmit) {
        return;
      }

      const currentConditions = conditionsRef.current;
      if (!currentConditions || currentConditions.length === 0) {
        showNotification({
          title: t('Missing Diagnosis'),
          message: t('Please add at least one diagnosis before submitting a claim'),
          color: 'red',
        });
        return;
      }

      if (!billingBot) {
        return;
      }

      setSubmitting(true);
      debouncedUpdateClaim.cancel();
      try {
        const result = await medplum.executeBot(billingBot.id, claim, 'application/fhir+json');
        showNotification({
          title: t('Claim Submitted'),
          message: result?.message || t('Claim successfully submitted to Candid Health'),
          color: 'green',
        });
        const updatedClaim = await medplum.readResource('Claim', claimToSubmit.id);
        setClaim(updatedClaim);
        await fetchCandidEncounter();
      } catch (err) {
        let errorMessage: string | undefined;
        try {
          const parsed = JSON.parse((err as Error).message);
          errorMessage = parsed?.errorMessage;
          notifications.show({
            color: 'red',
            icon: <IconCircleOff />,
            title: t('Error'),
            message: errorMessage,
          });
        } catch {
          showErrorNotification(err);
        }
      } finally {
        setSubmitting(false);
      }
    },
    [billingBot, claim, debouncedUpdateClaim, fetchCandidEncounter, medplum, setClaim]
  );

  const LOCKED_TOOLTIP = t('Sign and Lock the encounter in order to enable this action');

  const exportClaimMenu = (disabled?: boolean): JSX.Element => (
    <Menu shadow="md" width={200}>
      <Menu.Target>
        <Tooltip label={LOCKED_TOOLTIP} disabled={!disabled}>
          <Button
            component="div"
            variant="outline"
            leftSection={<IconDownload size={16} />}
            disabled={disabled}
            data-disabled={disabled || undefined}
          >
            {t('Export Claim')}
          </Button>
        </Tooltip>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>{t('Export Options')}</Menu.Label>
        <Menu.Item
          leftSection={<IconFileText size={14} />}
          onClick={async () => {
            await exportClaimAsCMS1500();
          }}
        >
          {t('CMS 1500 Form')}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Label>{t('Biên lai Việt Nam')}</Menu.Label>
        <Menu.Item leftSection={<IconPrinter size={14} />} onClick={exportReceipt06TT}>
          {t('Biên lai 06-TT (TT200/2014)')}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          leftSection={<IconFileText size={14} />}
          onClick={() => {
            showNotification({
              title: 'EDI X12',
              message: 'Please contact sales to enable EDI X12 export',
              color: 'blue',
            });
          }}
        >
          EDI X12
        </Menu.Item>
        <Menu.Item
          leftSection={<IconFileText size={14} />}
          onClick={() => {
            showNotification({
              title: 'NUCC Crosswalk',
              message: 'Please contact sales to enable NUCC Crosswalk export',
              color: 'blue',
            });
          }}
        >
          NUCC Crosswalk CSV
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );

  const handleConfirmSubmit = useCallback(
    async (coverageIds: string[]): Promise<void> => {
      setConfirmModalOpen(false);
      if (!claim) {
        return;
      }

      const resolved: WithId<Coverage>[] = [];
      for (const id of coverageIds) {
        if (id === SELF_PAY_VALUE) {
          const existing = coverages.find(isSelfPayCoverage);
          if (existing) {
            resolved.push(existing);
          } else {
            const created = (await createSelfPayCoverage(medplum, patient)) as WithId<Coverage>;
            setCoverages((prev) => [...prev, created]);
            resolved.push(created);
          }
        } else {
          const found = coverages.find((c) => c.id === id);
          if (found) {
            resolved.push(found);
          }
        }
      }

      if (resolved.length === 0) {
        return;
      }

      setCoverage(resolved[0]);
      debouncedUpdateClaim.cancel();
      const updatedClaim = await medplum.updateResource({
        ...claim,
        insurance: resolved.map((cov, index) => ({
          sequence: index + 1,
          focal: index === 0,
          coverage: { reference: getReferenceString(cov) },
        })),
      });
      setClaim(updatedClaim);
      await submitClaim(updatedClaim);
    },
    [claim, coverages, debouncedUpdateClaim, medplum, patient, setClaim, submitClaim]
  );

  const handleSubmitClaimClick = useCallback((): void => {
    if (!conditions.length) {
      showNotification({
        title: t('Missing Diagnosis'),
        message: t('Please add at least one diagnosis before submitting a claim'),
        color: 'red',
      });
      return;
    }
    setConfirmModalOpen(true);
  }, [conditions]);

  const renderClaimCard = (): JSX.Element | null => {
    if (!claim) {
      return null;
    }
    if (candidLoading || backgroundChecking || getEncounterBot === undefined) {
      return (
        <Card withBorder shadow="sm" p="md">
          <Skeleton height={20} width="60%" mb="sm" />
          <Skeleton height={14} width="40%" />
        </Card>
      );
    }
    if (candidEncounterId || candidStatus) {
      return (
        <ClaimSubmittedPanel
          status={candidStatus}
          claimAmount={candidClaimAmount ?? claim.total?.value ?? 0}
          createdAt={candidCreatedAt}
          candidEncounterId={resolvedCandidEncounterId ?? candidEncounterId}
          exportMenu={exportClaimMenu()}
        />
      );
    }
    return (
      <Card withBorder shadow="sm">
        <Flex justify="space-between">
          {exportClaimMenu(chartNoteStatus !== ChartNoteStatus.SignedAndLocked)}
          {billingBot && (
            <>
              <SubmitClaimModal
                opened={confirmModalOpen}
                submitting={submitting}
                coverages={coverages}
                selectedCoverage={coverage}
                patient={patient}
                encounter={encounter}
                conditions={conditions}
                practitioner={practitioner}
                chargeItems={chargeItems}
                onClose={() => setConfirmModalOpen(false)}
                onConfirm={handleConfirmSubmit}
              />
              <Tooltip label={LOCKED_TOOLTIP} disabled={chartNoteStatus === ChartNoteStatus.SignedAndLocked}>
                <Button
                  component="div"
                  variant="outline"
                  leftSection={<IconSend size={16} />}
                  loading={submitting}
                  onClick={chartNoteStatus === ChartNoteStatus.SignedAndLocked ? handleSubmitClaimClick : undefined}
                  disabled={chartNoteStatus !== ChartNoteStatus.SignedAndLocked}
                  data-disabled={chartNoteStatus !== ChartNoteStatus.SignedAndLocked || undefined}
                >
                  {t('Submit Claim')}
                </Button>
              </Tooltip>
            </>
          )}
          {billingBot === null && (
            <Button
              variant="outline"
              leftSection={<IconSend size={16} />}
              onClick={() => {
                window.open('https://www.medplum.com/contact', '_blank');
              }}
            >
              {t('Request to connect a billing service')}
            </Button>
          )}
        </Flex>
      </Card>
    );
  };

  return (
    <Stack gap="md">
      {renderClaimCard()}

      <Group grow align="flex-start">
        <VisitDetailsPanel
          practitioner={practitioner}
          encounter={encounter}
          onEncounterChange={handleEncounterChange}
        />
      </Group>

      {encounter && (
        <ConditionList
          patient={patient}
          encounter={encounter}
          conditions={conditions}
          setConditions={setConditions}
          onDiagnosisChange={handleDiagnosisChange}
        />
      )}

      {chargeItems && (
        <ChargeItemList
          patient={patient}
          encounter={encounter}
          chargeItems={chargeItems}
          updateChargeItems={updateChargeItems}
        />
      )}
    </Stack>
  );
};

const createDiagnosisArray = (conditions: Condition[]): ClaimDiagnosis[] => {
  return conditions.map((condition, index) => {
    const icd10Coding = condition.code?.coding?.find((c) => c.system === `${HTTP_HL7_ORG}/fhir/sid/icd-10-cm`);
    return {
      diagnosisCodeableConcept: {
        coding: icd10Coding
          ? [
              {
                ...icd10Coding,
                system: `${HTTP_HL7_ORG}/fhir/sid/icd-10`,
              },
            ]
          : [],
      },
      sequence: index + 1,
      type: [{ coding: [{ code: index === 0 ? 'principal' : 'secondary' }] }],
    };
  });
};

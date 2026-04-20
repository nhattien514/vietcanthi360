// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { Patient, ProjectMembership } from '@medplum/fhirtypes';
import { t } from '@medplum/react';
import { hasDoseSpotIdentifier, hasScriptSureIdentifier } from '../../components/utils';

export function patientPathPrefix(patientId: string): string {
  return `/Patient/${patientId}`;
}

export function prependPatientPath(patient: Patient | undefined, path: string): string {
  if (patient?.id) {
    return `${patientPathPrefix(patient.id)}${!path.startsWith('/') ? '/' : ''}${path}`;
  }

  return path;
}

export function formatPatientPageTabUrl(patientId: string, tab: PatientPageTabInfo): string {
  return `${patientPathPrefix(patientId)}/${tab.url.replace('%patient.id', patientId)}`;
}

export type PatientPageTabInfo = {
  id: string;
  url: string;
  label: string;
};

export function getPatientPageTabOrThrow(tabId: string): PatientPageTabInfo {
  const result = PatientPageTabs.find((tab) => tab.id === tabId);

  if (!result) {
    throw new Error(`Could not find patient page tab with id ${tabId}`);
  }
  return result;
}

/**
 * Returns the patient page tabs filtered based on user permissions.
 * Filters out e-prescribing tabs if the user doesn't have the corresponding integration access.
 * @param membership - The current user's project membership.
 * @returns Filtered array of patient page tabs.
 */
export function getPatientPageTabs(membership: ProjectMembership | undefined): PatientPageTabInfo[] {
  const hasDoseSpot = hasDoseSpotIdentifier(membership);
  const hasScriptSure = hasScriptSureIdentifier(membership);
  return getTranslatedPatientPageTabs().filter((tab) => {
    if (tab.id === 'dosespot') {
      return hasDoseSpot;
    }
    if (tab.id === 'scriptsure') {
      return hasScriptSure;
    }
    return true;
  });
}

function getTranslatedPatientPageTabs(): PatientPageTabInfo[] {
  return [
    { id: 'timeline', url: '', label: t('Timeline') },
    { id: 'edit', url: 'edit', label: t('Edit') },
    {
      id: 'encounter',
      url: 'Encounter?_count=20&_fields=_lastUpdated,period,status,serviceType&_sort=-_lastUpdated&patient=%patient.id',
      label: t('Visits'),
    },
    {
      id: 'tasks',
      url: 'Task',
      label: t('Tasks'),
    },
    {
      id: 'meds',
      url: 'MedicationRequest?_fields=medication[x],intent,status&_offset=0&_sort=-_lastUpdated&patient=%patient.id',
      label: t('Meds'),
    },
    { id: 'dosespot', url: 'dosespot', label: 'DoseSpot' },
    { id: 'scriptsure', url: 'scriptsure', label: 'ScriptSure' },
    {
      id: 'labs',
      url: 'ServiceRequest',
      label: t('Labs'),
    },
    {
      id: 'devices',
      url: 'Device?_fields=manufacturer,deviceName,status,distinctIdentifier,serialNumber&_offset=0&_sort=-_lastUpdated&patient=%patient.id',
      label: t('Devices'),
    },
    {
      id: 'documentreference',
      url: 'DocumentReference?subject=%patient.id',
      label: t('Documents'),
    },
    {
      id: 'careplan',
      url: 'CarePlan?_fields=_lastUpdated,status,intent,category,period&_sort=-_lastUpdated&patient=%patient.id',
      label: t('Care Plans'),
    },
    { id: 'message', url: 'Communication', label: t('Messages') },
    { id: 'export', url: 'export', label: t('Export') },
  ];
}

export const PatientPageTabs: PatientPageTabInfo[] = getTranslatedPatientPageTabs();

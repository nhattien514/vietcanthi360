// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Button, Group, Stack, Title } from '@mantine/core';
import { getDisplayString } from '@medplum/core';
import type { MedicationRequest } from '@medplum/fhirtypes';
import { ResourceTable, t, useMedplum, useResource } from '@medplum/react';
import { IconPrinter } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useCallback } from 'react';
import { useParams } from 'react-router';
import { showErrorNotification } from '../../utils/notifications';
import { printPrescription } from '../../utils/printPrescription';

/**
 * This is an example of a generic "Resource Display" page.
 * It uses the Medplum `<ResourceTable>` component to display a resource.
 * @returns A React component that displays a resource.
 */
export function ResourceDetailPage(): JSX.Element | null {
  const { resourceType, id } = useParams();
  const medplum = useMedplum();
  const resource = useResource({ reference: resourceType + '/' + id });

  const handlePrintPrescription = useCallback(async () => {
    if (resource?.resourceType === 'MedicationRequest') {
      try {
        await printPrescription(medplum, resource as MedicationRequest);
      } catch (error) {
        showErrorNotification(error);
      }
    }
  }, [medplum, resource]);

  if (!resource) {
    return null;
  }

  return (
    <Stack>
      <Group justify="space-between" align="center">
        <Title>{getDisplayString(resource)}</Title>
        {resourceType === 'MedicationRequest' && (
          <Button
            leftSection={<IconPrinter size={16} />}
            variant="light"
            onClick={handlePrintPrescription}
          >
            {t('In đơn thuốc')}
          </Button>
        )}
      </Group>
      <ResourceTable key={`${resourceType}/${id}`} value={resource} />
    </Stack>
  );
}

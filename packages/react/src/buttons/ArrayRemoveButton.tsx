// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { ActionIcon } from '@mantine/core';
import { IconCircleMinus } from '@tabler/icons-react';
import type { JSX, MouseEventHandler } from 'react';
import { t } from '../utils/i18n';

export interface ArrayRemoveButtonProps {
  readonly propertyDisplayName?: string;
  readonly onClick: MouseEventHandler;
  readonly testId?: string;
}

export function ArrayRemoveButton({ propertyDisplayName, onClick, testId }: ArrayRemoveButtonProps): JSX.Element {
  return (
    <ActionIcon
      title={propertyDisplayName ? `${t('Remove')} ${propertyDisplayName}` : t('Remove')}
      color="red.5"
      data-testid={testId}
      variant="subtle"
      onClick={onClick}
    >
      <IconCircleMinus size="1.25rem" />
    </ActionIcon>
  );
}

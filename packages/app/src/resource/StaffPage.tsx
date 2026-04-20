// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Anchor, Badge, Button, Group, Table, Title } from '@mantine/core';
import type { PractitionerRole } from '@medplum/fhirtypes';
import { Document, Loading, t, useMedplum } from '@medplum/react';
import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';

export function StaffPage(): JSX.Element {
  const medplum = useMedplum();
  const { id } = useParams() as { id: string };
  const navigate = useNavigate();
  const [roles, setRoles] = useState<PractitionerRole[] | undefined>();

  useEffect(() => {
    medplum
      .searchResources('PractitionerRole', `organization=Organization/${id}&_count=100`)
      .then(setRoles)
      .catch(() => setRoles([]));
  }, [medplum, id]);

  if (!roles) {
    return <Loading />;
  }

  return (
    <Document>
      <Group justify="space-between" mb="md">
        <Title order={3}>{t('Staff')} ({roles.length})</Title>
        <Button size="sm" onClick={() => navigate('/PractitionerRole/new')}>
          {t('+ Add Staff')}
        </Button>
      </Group>
      {roles.length === 0 ? (
        <p>{t('No staff assigned to this organization. Create a PractitionerRole to assign staff.')}</p>
      ) : (
        <Table striped highlightOnHover withTableBorder>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t('Name')}</Table.Th>
              <Table.Th>{t('Role')}</Table.Th>
              <Table.Th>{t('Specialty')}</Table.Th>
              <Table.Th>{t('Status')}</Table.Th>
              <Table.Th>{t('Actions')}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {roles.map((role) => (
              <Table.Tr key={role.id}>
                <Table.Td>
                  <Anchor onClick={() => role.practitioner?.reference && navigate('/' + role.practitioner.reference)}>
                    {role.practitioner?.display || role.practitioner?.reference || 'Unknown'}
                  </Anchor>
                </Table.Td>
                <Table.Td>{role.code?.[0]?.text || role.code?.[0]?.coding?.[0]?.display || '-'}</Table.Td>
                <Table.Td>{role.specialty?.[0]?.text || role.specialty?.[0]?.coding?.[0]?.display || '-'}</Table.Td>
                <Table.Td>
                  <Badge color={role.active ? 'green' : 'gray'}>{role.active ? t('Active') : t('Inactive')}</Badge>
                </Table.Td>
                <Table.Td>
                  <Anchor size="sm" onClick={() => navigate('/PractitionerRole/' + role.id)}>
                    {t('View')}
                  </Anchor>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </Document>
  );
}

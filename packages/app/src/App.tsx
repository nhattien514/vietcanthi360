// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import {
  ActionIcon,
  Badge,
  Box,
  CloseButton,
  Flex,
  Group,
  Overlay,
  Paper,
  ScrollArea,
  SimpleGrid,
  Text,
  Transition,
  UnstyledButton,
} from '@mantine/core';
import { MEDPLUM_VERSION } from '@medplum/core';
import type { UserConfiguration } from '@medplum/fhirtypes';
import type { NavbarMenu } from '@medplum/react';
import { AppShell, getLang, Loading, Logo, t, useMedplum } from '@medplum/react';
import type { Lang } from '@medplum/react';
import {
  IconBrandAsana,
  IconBuilding,
  IconCalendar,
  IconDatabase,
  IconDots,
  IconFileText,
  IconFolder,
  IconForms,
  IconHeartbeat,
  IconId,
  IconList,
  IconLock,
  IconLockAccess,
  IconMicroscope,
  IconPackages,
  IconPill,
  IconReceipt,
  IconReportMedical,
  IconStar,
  IconStethoscope,
  IconUsers,
  IconWebhook,
} from '@tabler/icons-react';
import type { FunctionComponent, JSX } from 'react';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { AppRoutes } from './AppRoutes';

import './App.css';

interface MoreMenuItem {
  label: string;
  href: string;
  icon: JSX.Element;
  category: string;
  adminOnly?: boolean;
}

const MORE_ITEMS: MoreMenuItem[] = [
  { label: 'Encounter', href: '/Encounter', icon: <IconStethoscope size={20} />, category: 'Clinical' },
  { label: 'Condition', href: '/Condition', icon: <IconHeartbeat size={20} />, category: 'Clinical' },
  { label: 'Observation', href: '/Observation', icon: <IconMicroscope size={20} />, category: 'Clinical' },
  { label: 'MedicationRequest', href: '/MedicationRequest', icon: <IconPill size={20} />, category: 'Clinical' },
  { label: 'CarePlan', href: '/CarePlan', icon: <IconFileText size={20} />, category: 'Clinical' },
  { label: 'Appointment', href: '/Appointment', icon: <IconCalendar size={20} />, category: 'Clinical' },
  { label: 'Communication', href: '/Communication', icon: <IconFileText size={20} />, category: 'Clinical' },
  { label: 'PractitionerRole', href: '/PractitionerRole', icon: <IconUsers size={20} />, category: 'Organization', adminOnly: true },
  { label: 'Coverage', href: '/Coverage', icon: <IconFileText size={20} />, category: 'Organization', adminOnly: true },
  { label: 'Claim', href: '/Claim', icon: <IconReceipt size={20} />, category: 'Billing', adminOnly: true },
  { label: 'ClaimResponse', href: '/ClaimResponse', icon: <IconReceipt size={20} />, category: 'Billing', adminOnly: true },
  { label: 'ChargeItem', href: '/ChargeItem', icon: <IconReceipt size={20} />, category: 'Billing', adminOnly: true },
  { label: 'ChargeItemDefinition', href: '/ChargeItemDefinition', icon: <IconReceipt size={20} />, category: 'Billing', adminOnly: true },
  { label: 'PlanDefinition', href: '/PlanDefinition', icon: <IconList size={20} />, category: 'Configuration', adminOnly: true },
  { label: 'ValueSet', href: '/ValueSet', icon: <IconList size={20} />, category: 'Configuration', adminOnly: true },
  { label: 'StructureDefinition', href: '/StructureDefinition', icon: <IconList size={20} />, category: 'Configuration', adminOnly: true },
  { label: 'Bot', href: '/Bot', icon: <IconBrandAsana size={20} />, category: 'Configuration', adminOnly: true },
];

function MorePanel(props: {
  opened: boolean;
  onClose: () => void;
  isAdmin: boolean;
}): JSX.Element {
  const navigate = useNavigate();
  const items = props.isAdmin ? MORE_ITEMS : MORE_ITEMS.filter((i) => !i.adminOnly);
  const categories = [...new Set(items.map((i) => i.category))];
  const [, forceUpdate] = useState(0);

  // Re-render when language changes
  useEffect(() => {
    const handler = (): void => forceUpdate((n) => n + 1);
    window.addEventListener('medplum-language-change', handler);
    return () => window.removeEventListener('medplum-language-change', handler);
  }, []);

  const handleClick = useCallback(
    (href: string) => {
      navigate(href)?.catch(console.error);
      props.onClose();
    },
    [navigate, props]
  );

  return (
    <>
      {props.opened && <Overlay fixed opacity={0.3} onClick={props.onClose} zIndex={199} />}
      <Transition mounted={props.opened} transition="slide-up" duration={200}>
        {(styles) => (
          <Paper
            shadow="xl"
            radius="lg"
            style={{
              ...styles,
              position: 'fixed',
              bottom: 60,
              left: 16,
              width: 380,
              maxHeight: 'calc(100vh - 100px)',
              zIndex: 200,
              border: '1px solid var(--mantine-color-gray-3)',
            }}
          >
            <Flex justify="space-between" align="center" px="md" pt="md" pb="xs">
              <Text fw={700} size="lg">
                {t('Menu')}
              </Text>
              <CloseButton onClick={props.onClose} />
            </Flex>
            <ScrollArea px="md" pb="md" style={{ maxHeight: 'calc(100vh - 180px)' }}>
              {categories.map((cat) => (
                <Box key={cat} mb="sm">
                  <Group gap={6} mb={6}>
                    <Badge size="sm" variant="light" color={getCategoryColor(cat)}>
                      {t(cat)}
                    </Badge>
                  </Group>
                  <SimpleGrid cols={2} spacing="xs">
                    {items
                      .filter((i) => i.category === cat)
                      .map((item) => (
                        <UnstyledButton
                          key={item.href}
                          onClick={() => handleClick(item.href)}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 8,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            transition: 'background 0.15s',
                          }}
                          onMouseEnter={(e) => {
                            (e.currentTarget as HTMLElement).style.background =
                              'var(--mantine-color-gray-1)';
                          }}
                          onMouseLeave={(e) => {
                            (e.currentTarget as HTMLElement).style.background = 'transparent';
                          }}
                        >
                          <ActionIcon variant="light" color={getCategoryColor(cat)} size="md" radius="md">
                            {item.icon}
                          </ActionIcon>
                          <Text size="sm" fw={500} truncate>
                            {t(item.label)}
                          </Text>
                        </UnstyledButton>
                      ))}
                  </SimpleGrid>
                </Box>
              ))}
            </ScrollArea>
          </Paper>
        )}
      </Transition>
    </>
  );
}

function getCategoryColor(cat: string): string {
  switch (cat) {
    case 'Clinical':
      return 'blue';
    case 'Organization':
      return 'teal';
    case 'Billing':
      return 'orange';
    case 'Configuration':
      return 'violet';
    default:
      return 'gray';
  }
}

export function App(): JSX.Element {
  const medplum = useMedplum();
  const config = medplum.getUserConfiguration();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [moreOpened, setMoreOpened] = useState(false);
  const [lang, setLang] = useState<Lang>(getLang());

  useEffect(() => {
    const handler = (): void => setMoreOpened((prev) => !prev);
    window.addEventListener('medplum-toggle-more', handler);
    return () => window.removeEventListener('medplum-toggle-more', handler);
  }, []);

  useEffect(() => {
    const handler = (): void => setLang(getLang());
    window.addEventListener('medplum-language-change', handler);
    return () => window.removeEventListener('medplum-language-change', handler);
  }, []);

  // Close panel on navigation
  useEffect(() => {
    setMoreOpened(false);
  }, [location.pathname]);

  const isAdmin = medplum.isSuperAdmin() || medplum.isProjectAdmin();

  const menus = useMemo(
    () => userConfigToMenu(config, lang),
    [config, lang]
  );

  if (medplum.isLoading()) {
    return <Loading />;
  }

  return (
    <AppShell
      logo={<Logo size={24} />}
      pathname={location.pathname}
      searchParams={searchParams}
      version={MEDPLUM_VERSION}
      menus={menus}
      displayAddBookmark={!!config?.id}
    >
      <Suspense fallback={<Loading />}>
        <AppRoutes />
      </Suspense>
      <MorePanel opened={moreOpened} onClose={() => setMoreOpened(false)} isAdmin={isAdmin} />
    </AppShell>
  );
}

function userConfigToMenu(config: UserConfiguration | undefined, _lang: Lang): NavbarMenu[] {
  const result =
    config?.menu?.map((menu) => ({
      title: t(menu.title ?? ''),
      links:
        menu.link?.map((link) => ({
          label: t(link.name ?? ''),
          href: link.target,
          icon: getIcon(link.target),
        })) || [],
    })) || [];

  result.push({
    title: t('Settings'),
    links: [
      {
        label: t('Security'),
        href: '/security',
        icon: <IconLock />,
      },
    ],
  });

  result.push({
    title: '',
    links: [
      {
        label: t('More'),
        href: '/toggle-more',
        icon: <IconDots />,
      },
    ],
  });

  return result;
}

const resourceTypeToIcon: Record<string, FunctionComponent> = {
  Patient: IconStar,
  Practitioner: IconId,
  Organization: IconBuilding,
  ServiceRequest: IconReceipt,
  DiagnosticReport: IconReportMedical,
  Questionnaire: IconForms,
  Project: IconFolder,
  admin: IconBrandAsana,
  AccessPolicy: IconLockAccess,
  Subscription: IconWebhook,
  batch: IconPackages,
  Observation: IconMicroscope,
};

function getIcon(to: string): JSX.Element | undefined {
  if (to.includes('admin/super/db')) {
    return <IconDatabase />;
  }
  try {
    const resourceType = new URL(to, 'https://app.medplum.com').pathname.split('/')[1];
    if (resourceType in resourceTypeToIcon) {
      const Icon = resourceTypeToIcon[resourceType];
      return <Icon />;
    }
  } catch (_err) {
    // Ignore
  }
  return undefined;
}

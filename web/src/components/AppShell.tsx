import { useQuery } from '@tanstack/react-query';
import {
  ChartColumn,
  ClipboardList,
  Factory,
  Languages,
  LogOut,
  Package,
  UserRound,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { api } from '../lib/api';
import { useSignOut, useUser } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { useScheme, type Scheme } from '../lib/theme';
import { Dialog } from './Dialog';
import { Brand } from './Logo';
import { Button, Segmented } from './ui';

export const FLOOR_KEY = ['floor'] as const;

/** Floor data is shared by the shell badge, the floor page and the report dialog. */
export function useFloor(includeRetired = false) {
  return useQuery({
    queryKey: [...FLOOR_KEY, includeRetired],
    queryFn: () => api.floor(includeRetired),
    refetchInterval: 30_000,
  });
}

function Preferences() {
  const { t, locale, setLocale } = useI18n();
  const [scheme, setScheme] = useScheme();
  const signOut = useSignOut();
  return (
    <div className="prefs">
      <div className="prefs__row">
        <span>{t('prefs.language')}</span>
        <Segmented
          label={t('prefs.language')}
          value={locale}
          onChange={setLocale}
          options={[
            { value: 'ar', label: 'العربية' },
            { value: 'en', label: 'English' },
          ]}
        />
      </div>
      <div className="prefs__row">
        <span>{t('prefs.theme')}</span>
        <Segmented<Scheme>
          label={t('prefs.theme')}
          value={scheme}
          onChange={setScheme}
          options={[
            { value: 'system', label: t('prefs.system') },
            { value: 'light', label: t('prefs.light') },
            { value: 'dark', label: t('prefs.dark') },
          ]}
        />
      </div>
      <Button
        variant="quiet"
        block
        busy={signOut.isPending}
        onClick={() => signOut.mutate()}
        icon={<LogOut size={16} className="flip-rtl" aria-hidden="true" />}
      >
        {t('prefs.signOut')}
      </Button>
    </div>
  );
}

function Who() {
  const user = useUser();
  const { t } = useI18n();
  return (
    <div className="who">
      <span className="who__avatar" aria-hidden="true">
        {user.fullName.trim().charAt(0)}
      </span>
      <span style={{ minInlineSize: 0 }}>
        <span className="who__name">{user.fullName}</span>
        <span className="who__role">{t(`enums.role.${user.role}`)}</span>
      </span>
    </div>
  );
}

export function AppShell() {
  const { t, locale, setLocale } = useI18n();
  const floor = useFloor();
  const [sheetOpen, setSheetOpen] = useState(false);
  const down = floor.data?.flatMap((line) => line.machines).filter((m) => m.activeStop).length ?? 0;

  const links = [
    { to: '/', label: t('nav.floor'), icon: Factory, badge: down },
    { to: '/orders', label: t('nav.orders'), icon: Wrench, badge: 0 },
    { to: '/parts', label: t('nav.parts'), icon: Package, badge: 0 },
    { to: '/insights', label: t('nav.insights'), icon: ChartColumn, badge: 0 },
    { to: '/handover', label: t('nav.handover'), icon: ClipboardList, badge: 0 },
  ];

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        {t('app.skip')}
      </a>

      <div className="topbar">
        <Link className="brand" to="/">
          <Brand sub={false} />
        </Link>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <Button
            size="small"
            variant="quiet"
            onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
            icon={<Languages size={16} aria-hidden="true" />}
          >
            <span lang={locale === 'ar' ? 'en' : 'ar'}>{t('prefs.switchTo')}</span>
          </Button>
          <Button
            size="small"
            variant="quiet"
            aria-label={t('prefs.menu')}
            onClick={() => setSheetOpen(true)}
            icon={<UserRound size={16} aria-hidden="true" />}
          />
        </div>
      </div>

      <aside className="rail">
        <Link className="brand" to="/">
          <Brand />
        </Link>
        <nav className="nav" aria-label={t('nav.label')}>
          {links.map(({ to, label, icon: Icon, badge }) => (
            <NavLink key={to} to={to} end={to === '/'} className="nav__link">
              <Icon size={20} aria-hidden="true" />
              <span>{label}</span>
              {badge > 0 && (
                <span className="nav__badge">
                  {badge}
                  <span className="sr-only"> {t('floor.summaryDown')}</span>
                </span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="rail__foot">
          <Who />
          <Preferences />
        </div>
      </aside>

      <main className="main" id="main" tabIndex={-1}>
        <div className="main__inner">
          <Outlet />
        </div>
      </main>

      <Dialog open={sheetOpen} onClose={() => setSheetOpen(false)} title={t('prefs.menu')}>
        <Who />
        <div style={{ marginBlockStart: '1rem' }}>
          <Preferences />
        </div>
      </Dialog>
    </div>
  );
}

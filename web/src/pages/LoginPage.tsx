import { useQuery } from '@tanstack/react-query';
import { CircleAlert, Languages } from 'lucide-react';
import type { FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Field } from '../components/Field';
import { Brand, Gear } from '../components/Logo';
import { Button } from '../components/ui';
import { api } from '../lib/api';
import { useMe, useSignIn } from '../lib/auth';
import { formValues, isFormLevelError, useFieldErrors } from '../lib/forms';
import { useDocumentTitle } from '../lib/hooks';
import { useI18n } from '../lib/i18n';

export function LoginPage() {
  const { t, locale, setLocale, errorText } = useI18n();
  const me = useMe();
  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: Infinity });
  const signIn = useSignIn();
  const location = useLocation();
  const fields = useFieldErrors(t);
  useDocumentTitle(t('auth.title'));

  if (me.data) {
    const from = (location.state as { from?: string } | null)?.from;
    return <Navigate to={from ?? '/'} replace />;
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!fields.check(event.currentTarget)) return;
    const values = formValues(event.currentTarget);
    // Passwords are sent exactly as typed.
    const password = new FormData(event.currentTarget).get('password') as string;
    signIn.password.mutate({ email: values.email!, password }, { onError: fields.fromServer });
  };

  const error = signIn.password.error ?? signIn.demo.error;
  const showError = isFormLevelError(error);
  const headline = t('auth.lead');

  return (
    <div className="login">
      <header className="login__poster">
        <Gear className="login__gear" />
        <div className="brand">
          <Brand />
        </div>
        <p className="login__headline">{headline}</p>
        <ol className="login__points">
          {(['one', 'two', 'three'] as const).map((key, i) => (
            <li key={key}>
              <span className="num">0{i + 1}</span>
              <span>{t(`auth.points.${key}`)}</span>
            </li>
          ))}
        </ol>
      </header>

      <main className="login__panel" id="main">
        <div className="login__box">
          <div className="login__head">
            <h1>{t('auth.title')}</h1>
            <Button
              size="small"
              variant="quiet"
              onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
              icon={<Languages size={16} aria-hidden="true" />}
            >
              <span lang={locale === 'ar' ? 'en' : 'ar'}>{t('prefs.switchTo')}</span>
            </Button>
          </div>

          <form className="form" noValidate onSubmit={submit} onInput={fields.onInput}>
            <Field label={t('auth.email')} name="email" error={fields.errors.email}>
              {(control) => (
                <input
                  className="input input--ltr"
                  type="email"
                  required
                  autoComplete="username"
                  inputMode="email"
                  {...control}
                />
              )}
            </Field>
            <Field label={t('auth.password')} name="password" error={fields.errors.password}>
              {(control) => (
                <input
                  className="input input--ltr"
                  type="password"
                  required
                  autoComplete="current-password"
                  {...control}
                />
              )}
            </Field>
            {showError && (
              <div className="alert" role="alert">
                <CircleAlert size={18} aria-hidden="true" />
                <p>{errorText(error)}</p>
              </div>
            )}
            <Button type="submit" variant="dark" block busy={signIn.password.isPending}>
              {t('auth.submit')}
            </Button>
          </form>

          {meta.data?.demoMode && (
            <section className="demo" aria-labelledby="demo-title">
              <h2 id="demo-title">{t('auth.demoTitle')}</h2>
              <p>{t('auth.demoLead')}</p>
              <div className="demo__buttons">
                <Button
                  variant="primary"
                  busy={signIn.demo.isPending && signIn.demo.variables === 'supervisor'}
                  onClick={() => signIn.demo.mutate('supervisor')}
                >
                  {t('auth.demoSupervisor')}
                </Button>
                <Button
                  busy={signIn.demo.isPending && signIn.demo.variables === 'technician'}
                  onClick={() => signIn.demo.mutate('technician')}
                >
                  {t('auth.demoTechnician')}
                </Button>
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

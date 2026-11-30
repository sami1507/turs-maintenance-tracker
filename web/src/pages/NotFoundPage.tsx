import { Link } from 'react-router';
import { useDocumentTitle } from '../lib/hooks';
import { useI18n } from '../lib/i18n';

export function NotFoundPage() {
  const { t } = useI18n();
  useDocumentTitle(t('errors.notFoundTitle'));
  return (
    <div className="lost">
      <p className="lost__code" aria-hidden="true">
        404
      </p>
      <h1>{t('errors.notFoundTitle')}</h1>
      <p>{t('errors.notFoundLead')}</p>
      <Link className="btn btn--primary" to="/">
        {t('errors.goHome')}
      </Link>
    </div>
  );
}

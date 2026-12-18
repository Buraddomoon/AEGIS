import { translate } from './i18n'
import { date } from './lib'
import type { Lab } from './types'

export function LinuxTrust({ lab }: { lab: Lab }) {
  const trust = lab.trust
  const validHash = (value: unknown): value is string =>
    typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
  const matched =
    trust?.matches_deployment === true &&
    validHash(trust.configuration_hash) &&
    trust.configuration_hash === trust.deployment_configuration_hash
  return (
    <div className="notice linux-trust-notice" role="status" aria-label={translate('trustLinux')}>
      <div>
        <strong>
          {matched
            ? translate('linkCorrespondsToCurrentConfidence')
            : translate('trustRequiresLinkReview')}
        </strong>
        {validHash(trust?.configuration_hash) && (
          <p>
            {translate('revisedLink')} <code>{trust.configuration_hash}</code>
          </p>
        )}
        {validHash(trust?.deployment_configuration_hash) && (
          <p>
            {translate('currentDeployment')} <code>{trust.deployment_configuration_hash}</code>
          </p>
        )}
        {trust?.reviewed_at && (
          <p>
            {translate('reviewRegisteredIn')} {date(trust.reviewed_at)} {translate('environmentV')}
            {lab.environment_version}
          </p>
        )}
        <p>{translate('existingPreflightAndLaboratoryAuthorizationAreCheckedSeparately')}</p>
      </div>
    </div>
  )
}

import { openExternalLink } from '../../lib/creatorLink'
import { safeExternalUrl } from '../../lib/safeUrl.js'

// Anchor for user-supplied or signed external URLs. Renders nothing unless the
// URL is a plain http(s) link, and on Android hands it to the system browser
// instead of navigating the app WebView (which ignores target="_blank").
export const ExternalAnchor = ({ href, children, ...props }) => {
  const safeHref = safeExternalUrl(href)
  if (!safeHref) return null
  return (
    <a
      {...props}
      href={safeHref}
      onClick={(event) => openExternalLink(event, safeHref)}
      rel="noopener noreferrer"
      target="_blank"
    >
      {children}
    </a>
  )
}

import { usePrivacy } from '../lib/privacy.jsx'
import { pageById } from '../lib/menu.js'
import { LockIcon } from './Icons.jsx'
import { Button } from './Modal.jsx'

// Lock message with an Unlock button, shown in place of private content.
export function LockedNotice({ children, className = '' }) {
  const { requestUnlock } = usePrivacy()
  return (
    <div className={`flex flex-col items-center gap-4 text-center ${className}`}>
      <LockIcon className="h-8 w-8 text-gray-500" />
      <p className="text-sm text-gray-400">{children}</p>
      <Button variant="ghost" onClick={requestUnlock}>
        Unlock
      </Button>
    </div>
  )
}

// Route wrapper: holds the page back while it's private and locked.
export default function PrivatePage({ id, children }) {
  const { isHidden } = usePrivacy()
  if (!isHidden(id)) return children
  return <LockedNotice className="pt-[20vh]">{pageById[id].label} is private.</LockedNotice>
}
